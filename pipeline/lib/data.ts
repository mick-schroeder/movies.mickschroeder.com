import * as z from "zod"
import type {
  Catalog,
  CatalogMovie,
  ListMovie,
  MovieRatings,
  Note,
  RankDay,
  Scores,
} from "../../src/lib/types.ts"
import config from "../config.ts"
import type { Movie } from "./types.ts"

// Everything the nightly build carries from one night to the next (see src/lib/types.ts).
// It lives on the live site under data/; each run downloads it, adds tonight, and writes it back.
export interface Data {
  rankings: RankDay[]
  catalog: Catalog
  scores: Scores
  notes: Note[]
}

export const FILES = {
  rankings: "data/rankings.json",
  catalog: "data/movies.json",
  scores: "data/scores.json",
  notes: "data/notes.json",
} as const

/** A night's public list: best-pictures-YYYYMMDD.json, like Steven Lu's movies-YYYYMMDD.json. */
export const datedFilename = (date: string) =>
  `best-pictures-${date.replaceAll("-", "")}.json`

async function download<T>(path: string): Promise<T | null> {
  const url = `${config.SITE_URL}/${path}`
  const resp = await fetch(url)
  if (resp.ok) return resp.json() as Promise<T>
  if (resp.status === 404) return null
  throw new Error(`${url} responded with ${resp.status}`)
}

// Downloads the data from the live site. If it isn't there, returns null when
// `allowMissing` is set and throws otherwise, so a bad download can't replace
// the history with nothing. The notes may be missing: they began after the rest.
export async function load({ allowMissing = false } = {}) {
  const [rankings, catalog, scores, notes] = await Promise.all([
    download<RankDay[]>(FILES.rankings),
    download<Catalog>(FILES.catalog),
    download<Scores>(FILES.scores),
    download<Note[]>(FILES.notes),
  ])
  if (rankings && catalog && scores)
    return { rankings, catalog, scores, notes: notes ?? [] }
  if (allowMissing && !rankings) return null
  throw new Error(
    `${config.SITE_URL}/data/ is missing a file (first run? use --new-history)`
  )
}

// Records `movies` (best first) as the standings for `date`, refreshes their details,
// and keeps tonight's standing scores. A rerun on the same date replaces it.
export function addNight(
  data: Data,
  date: string,
  movies: Movie[],
  scores: Scores
): Data {
  const rankings = data.rankings.filter((night) => night.date !== date)
  rankings.push({ date, ids: movies.map((movie) => movie.tmdb_id!) })

  const catalog = { ...data.catalog }
  for (const movie of movies) catalog[movie.tmdb_id!] = catalogMovie(movie)

  return {
    rankings: rankings.toSorted((a, b) => a.date.localeCompare(b.date)),
    catalog,
    scores,
    notes: data.notes,
  }
}

/** A movie's details as data/movies.json keeps them. */
export function catalogMovie(movie: Movie): CatalogMovie {
  const { title, imdb_id, poster_url, release_date, links } = movie
  const { backdrop_url = null, genres = [], runtime = null } = movie
  const { trailer_url = null } = movie
  const ratings: MovieRatings = Object.fromEntries(
    Object.entries({
      imdb: movie.imdb_rating,
      letterboxd: movie.letterboxd_rating,
      rt_critics: movie.rt_score,
      rt_audience: movie.rt_audience_score,
      metacritic: movie.metacritic_score,
    }).filter(([, value]) => value != null)
  )
  return {
    title,
    imdb_id: imdb_id!,
    poster_url,
    backdrop_url,
    release_date,
    genres,
    runtime,
    trailer_url,
    ...(links && Object.keys(links).length && { links }),
    ...(Object.keys(ratings).length && { ratings }),
  }
}

/** A night's standings in the public list format. */
export const toList = (ids: number[], catalog: Catalog): ListMovie[] =>
  ids.map((id) => {
    const { title, imdb_id, poster_url, genres } = catalog[id]!
    return { title, tmdb_id: id, imdb_id, poster_url, genres }
  })

// The files' shapes; the checks across nights and movies are in validate()
const schema = z.object({
  rankings: z.array(
    z.object({
      date: z.iso.date(),
      ids: z.array(z.int()).min(1).max(config.LIST_SIZE),
      source: z.literal("stevenlu").optional(),
    })
  ),
  catalog: z.record(
    z.string(),
    z.object({
      title: z.string().min(1),
      imdb_id: z.string().regex(/^tt\d+$/),
      poster_url: z.string().nullable(),
      // Missing on movies last ranked before backdrops were kept
      backdrop_url: z.string().nullable().optional(),
      release_date: z.iso.date().nullable(),
      genres: z.array(z.string()),
      runtime: z.int().positive().nullable(),
      trailer_url: z.url().nullable(),
      links: z
        .object({
          rottentomatoes: z.url().optional(),
          metacritic: z.url().optional(),
        })
        .optional(),
      ratings: z
        .object({
          imdb: z.number().min(0).max(10).optional(),
          letterboxd: z.number().min(0).max(10).optional(),
          rt_critics: z.number().min(0).max(100).optional(),
          rt_audience: z.number().min(0).max(100).optional(),
          metacritic: z.number().min(0).max(100).optional(),
        })
        .optional(),
    })
  ),
  scores: z.record(z.string(), z.number()),
  notes: z.array(
    z.object({ id: z.int(), date: z.iso.date(), text: z.string().min(1) })
  ),
})

// Throws if the data isn't safe to publish
export function validate(data: Data) {
  const result = schema
    .superRefine(({ rankings, catalog }, ctx) => {
      const error = (message: string) =>
        ctx.addIssue({ code: "custom", message })
      rankings.forEach(({ date, ids }, i) => {
        if (i > 0 && date <= rankings[i - 1]!.date)
          error(`night ${i} (${date}) is out of order`)
        if (new Set(ids).size !== ids.length) error(`${date} repeats an id`)
        for (const id of ids) {
          if (!catalog[id]) error(`${date} has id ${id} with no movie details`)
        }
      })
    })
    .safeParse(data)

  if (!result.success) {
    throw new Error(
      `data/ failed validation:\n${z.prettifyError(result.error)}`
    )
  }
}
