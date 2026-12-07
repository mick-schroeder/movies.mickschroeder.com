import { setTimeout as sleep } from "node:timers/promises"
import config from "../config.ts"
import type { Movie } from "./types.ts"

interface TmdbMovie {
  id: number
  title: string
  release_date?: string
  vote_count: number
  poster_path: string | null
  backdrop_path: string | null
}

interface TmdbPage {
  results: TmdbMovie[]
  total_pages: number
}

export interface TmdbDetails extends TmdbMovie {
  imdb_id: string | null
  overview: string
  revenue: number
  production_companies: { name: string }[]
  runtime: number | null
  genres: { id: number; name: string }[]
  videos: { results: TmdbVideo[] }
  credits: {
    cast: { name: string }[]
    crew: { name: string; job: string }[]
  }
}

interface TmdbVideo {
  site: string
  type: string
  key: string
  official: boolean
  iso_639_1: string
}

// On a 429, waits for Retry-After (1s if missing) and tries again, up to `retries` times
async function request<T>(
  url: string,
  data: Record<string, string | number>,
  retries = 3
): Promise<T> {
  const params = new URLSearchParams({ api_key: config.TMDB_KEY })
  for (const [key, value] of Object.entries(data))
    params.set(key, String(value))
  const resp = await fetch(`https://api.themoviedb.org/3${url}?${params}`)

  if (resp.status === 429 && retries > 0) {
    await sleep((Number(resp.headers.get("retry-after")) || 1) * 1100)
    return request(url, data, retries - 1)
  }

  if (resp.status !== 200) {
    throw new Error(`TMDB responded with ${resp.status} instead of 200`)
  }

  return resp.json() as Promise<T>
}

export const posterUrl = (path: string | null) =>
  path ? config.TMDB_POSTER_URL + path : null
export const backdropUrl = (path: string | null) =>
  path ? config.TMDB_BACKDROP_URL + path : null

// "Science Fiction" -> "science_fiction"
export const genreSlugs = (details: TmdbDetails) =>
  details.genres.map((genre) =>
    genre.name
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .join("_")
  )

/** The movie's YouTube trailer, official and English first, or null. */
export function trailerUrl(details: TmdbDetails) {
  const trailers = details.videos.results.filter(
    (video) => video.site === "YouTube" && video.type === "Trailer"
  )
  const rank = (video: TmdbVideo) =>
    Number(!video.official) + Number(video.iso_639_1 !== "en")
  const best = trailers.toSorted((a, b) => rank(a) - rank(b))[0]
  return best ? `https://www.youtube.com/watch?v=${best.key}` : null
}

/** The movie's directors, usually one. */
export const directors = (details: TmdbDetails) =>
  details.credits.crew
    .filter((person) => person.job === "Director")
    .map((person) => person.name)

const formatMovie = (movie: TmdbMovie): Movie => ({
  id: movie.id,
  title: movie.title,
  release_date: movie.release_date || null,
  vote_count: movie.vote_count,
  poster_url: posterUrl(movie.poster_path),
  backdrop_url: backdropUrl(movie.backdrop_path),
})

const isoDate = (date: Date) => date.toISOString().slice(0, 10)

/** The earliest release date that still counts, DAYS_BACK days ago. */
function oldestRelease() {
  const from = new Date()
  from.setUTCDate(from.getUTCDate() - config.DAYS_BACK)
  return isoDate(from)
}

function discover(page: number) {
  return request<TmdbPage>("/discover/movie", {
    sort_by: "popularity.desc",
    "vote_count.gte": config.MIN_VOTES_ALL_LISTS,
    "vote_average.gte": config.MIN_TMDB_RATING,
    page,
    language: "en-US",
    region: "US",
    "primary_release_date.gte": oldestRelease(),
    "primary_release_date.lte": isoDate(new Date()),
  })
}

/** Every movie released in the last DAYS_BACK days that passes the vote filters. */
export async function getMovies(): Promise<Movie[]> {
  const first = await discover(1)
  const movies = [...first.results]

  for (let page = 2; page <= first.total_pages; page++) {
    movies.push(...(await discover(page)).results)
  }

  return movies.map(formatMovie)
}

export function getMovie(id: number) {
  return request<TmdbDetails>(`/movie/${id}`, {
    append_to_response: "videos,credits",
  })
}

/** One movie as getMovies() returns it, or null if it's over DAYS_BACK days old. */
export async function getRecentMovie(id: number): Promise<Movie | null> {
  const movie = formatMovie(await getMovie(id))
  return (movie.release_date ?? "") >= oldestRelease() ? movie : null
}

/** The TMDB id for an IMDb id, or null if TMDB doesn't know it. */
export async function findByImdbId(imdbId: string): Promise<number | null> {
  const found = await request<{ movie_results: { id: number }[] }>(
    `/find/${imdbId}`,
    { external_source: "imdb_id" }
  )
  return found.movie_results[0]?.id ?? null
}
