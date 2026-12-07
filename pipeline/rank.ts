import config from "./config.ts"
import { scoreMovies } from "./lib/anthropic.ts"
import getRatings from "./lib/mdblist.ts"
import * as tmdb from "./lib/tmdb.ts"
import type { Movie, Scores } from "./lib/types.ts"

export async function addTmdbDetails(movies: Movie[]) {
  for (const movie of movies) {
    const details = await tmdb.getMovie(movie.id)
    Object.assign(movie, {
      tmdb_id: details.id,
      imdb_id: details.imdb_id,
      revenue: details.revenue === 0 ? null : details.revenue,
      genres: tmdb.genreSlugs(details),
      runtime: details.runtime || null,
      overview: details.overview || null,
      directors: tmdb.directors(details),
      top_actors: details.credits.cast.slice(0, 3).map(({ name }) => name),
      production_companies: details.production_companies.map(
        ({ name }) => name
      ),
      trailer_url: tmdb.trailerUrl(details),
    })
  }
}

async function addRatings(movies: Movie[]) {
  const ratings = await getRatings(movies.map((movie) => movie.tmdb_id!))
  for (const movie of movies) Object.assign(movie, ratings[movie.tmdb_id!])
}

// Every movie released in the last DAYS_BACK days, with details and ratings
export async function getMovies(): Promise<Movie[]> {
  const unique = new Map((await tmdb.getMovies()).map((m) => [m.id, m]))
  const movies = [...unique.values()]
  await addTmdbDetails(movies)
  await addRatings(movies)
  console.table(movies, [
    "id",
    "imdb_id",
    "title",
    "release_date",
    "metacritic_score",
    "imdb_rating",
    "imdb_votes",
    "rt_score",
    "rt_audience_score",
    "letterboxd_rating",
    "letterboxd_votes",
    "vote_count",
    "revenue",
  ])
  return movies
}

// Each movie's standing score: a moving average of its nightly AI scores, so one noisy
// night moves it a little and a real change shows within a week or so.
// A new movie starts at tonight's score; a movie the AI skipped tonight keeps its standing.
// A movie that left the pool keeps its last score for good: its final verdict, which
// the year pages rank by.
export function standingScores(
  movies: { id: number }[],
  tonight: Scores,
  previous: Scores
): Scores {
  const scores: Scores = { ...previous }
  for (const { id } of movies) {
    const before = previous[id]
    const now = tonight[id]
    const score =
      before == null
        ? now
        : now == null
          ? before
          : config.SMOOTHING * now + (1 - config.SMOOTHING) * before
    if (score != null) scores[id] = Math.round(score * 10) / 10
  }
  return scores
}

// Only what the prompt describes, and no empty fields, to keep the request small
const PROMPT_FIELDS = [
  "id",
  "title",
  "release_date",
  "genres",
  "revenue",
  "rt_audience_score",
  "imdb_rating",
  "imdb_votes",
  "letterboxd_rating",
  "letterboxd_votes",
  "rt_score",
  "metacritic_score",
] as const

const promptData = (movie: Movie) =>
  Object.fromEntries(
    PROMPT_FIELDS.filter((key) => movie[key] != null).map((key) => [
      key,
      movie[key],
    ])
  ) as { id: number }

// Only score movies enough people have rated, so the ratings have settled
export const hasTraction = (movie: Movie) =>
  (movie.vote_count ?? 0) >= config.MIN_VOTES ||
  (movie.imdb_votes ?? 0) >= config.MIN_IMDB_VOTES

// Tonight's standings. `previousScores` is last night's { [tmdb_id]: standing score }.
// Returns LIST_SIZE full movie objects, best first, and every eligible movie's standing score.
export async function rankMovies(
  allMovies: Movie[],
  previousScores: Scores = {}
) {
  // best-pictures.json requires an imdb_id (consumers match on it), so skip movies without one.
  const movies = allMovies.filter(
    (movie) => movie.imdb_id && hasTraction(movie)
  )
  console.log({
    candidates: allMovies.length,
    with_min_votes: movies.length,
    min_votes: config.MIN_VOTES,
    min_imdb_votes: config.MIN_IMDB_VOTES,
  })

  if (movies.length < config.LIST_SIZE) {
    throw new Error(
      `Only ${movies.length} movies have enough votes, need ${config.LIST_SIZE}. Lower MIN_VOTES, MIN_IMDB_VOTES or LIST_SIZE.`
    )
  }

  checkRatings(movies)
  const tonight = await scoreMovies(movies.map(promptData))
  checkScores(movies, tonight)
  return pickTop(movies, standingScores(movies, tonight, previousScores))
}

// Throws if most movies came back with no ratings (an MDBList outage that didn't
// error), since the AI would then be scoring blind
export function checkRatings(movies: Movie[]) {
  const rated = movies.filter((movie) => movie.imdb_rating != null).length
  if (rated < movies.length / 2) {
    throw new Error(
      `Only ${rated} of ${movies.length} movies have an IMDb rating. Is MDBList down?`
    )
  }
}

// Throws if tonight's scores look broken: nearly all the same, or most movies unscored
export function checkScores(movies: { id: number }[], tonight: Scores) {
  const values = movies.map((m) => tonight[m.id]).filter((s) => s != null)
  const missing = movies.length - values.length
  if (missing) console.warn(`The AI skipped ${missing} movies tonight`)
  if (values.length < movies.length / 2) {
    throw new Error(`The AI scored only ${values.length} of ${movies.length}`)
  }
  const spread = Math.max(...values) - Math.min(...values)
  if (spread < 20) {
    throw new Error(`Tonight's scores only span ${spread} points`)
  }
}

// The LIST_SIZE movies with the highest standing scores. Movies with no score are left out,
// so if the AI scored too few, the size check in build.ts fails the run.
export function pickTop<T extends { id: number }>(movies: T[], scores: Scores) {
  const ranked = movies
    .filter((movie) => scores[movie.id] != null)
    .toSorted((a, b) => scores[b.id]! - scores[a.id]!)
    .slice(0, config.LIST_SIZE)
  return { ranked, scores }
}
