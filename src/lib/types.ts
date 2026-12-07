// The published files, shared by the nightly pipeline and the site.
//
// Public contract, Steven Lu's popular-movies format (an array of ListMovie):
//   best-pictures.json            the current standings
//   best-pictures-YYYYMMDD.json   each night's standings, like his movies-YYYYMMDD.json
//   best-pictures-YYYY.json       each year's best movies
//
// The site's own working data, not a contract (free to change):
//   data/rankings.json   every night's tmdb ids, best first (RankDay[])
//   data/movies.json     details of every movie that has been in the standings (Catalog)
//   data/scores.json     the latest standing scores the pipeline smooths from (Scores)
//   data/log.json        what the AI curator added and removed, and why, oldest first (LogEntry[])

/** One movie in the best-pictures*.json files. Don't change it. */
export interface ListMovie {
  title: string
  tmdb_id: number
  imdb_id: string
  poster_url: string | null
  genres: string[]
}

/** One night's standings in data/rankings.json: tmdb ids, best first. */
export interface RankDay {
  date: string // YYYY-MM-DD
  ids: number[]
  /** Set on nights backfilled from Steven Lu's popular-movies lists, before this site's own rankings began. */
  source?: "stevenlu"
}

/** Pages about a movie that can't be built from its ids (from MDBList). */
export interface MovieLinks {
  rottentomatoes?: string
  metacritic?: string
}

/** A movie's ratings the last night it was ranked (from MDBList); those it has. */
export interface MovieRatings {
  /** Out of 10. */
  imdb?: number
  /** Out of 10, as MDBList gives it; Letterboxd itself shows it out of 5. */
  letterboxd?: number
  /** The percentage of critics, and of the audience, who liked it. */
  rt_critics?: number
  rt_audience?: number
  /** Out of 100. */
  metacritic?: number
}

/** One movie in data/movies.json. */
export interface CatalogMovie {
  title: string
  imdb_id: string
  poster_url: string | null
  /** A wide, text-free still for page backgrounds; missing on movies last
   * ranked before these were kept. */
  backdrop_url?: string | null
  release_date: string | null
  genres: string[]
  /** In minutes. */
  runtime: number | null
  /** A YouTube trailer. */
  trailer_url: string | null
  links?: MovieLinks
  /** Missing on movies last ranked before these were kept. */
  ratings?: MovieRatings
}

/** data/movies.json, by tmdb id. */
export type Catalog = Record<string, CatalogMovie>

/** One change in data/log.json: a movie joined or left the list. */
export interface LogEntry {
  date: string // YYYY-MM-DD
  /** The movie's tmdb id. */
  id: number
  event: "added" | "removed"
  /** Added: the AI curator's note on the movie, or null until it writes one.
   * Removed: why it left. */
  text: string | null
}

/** data/scores.json: { [tmdb_id]: standing score } after the latest night. A movie
 * that left the pool keeps its last score, its final verdict. */
export type Scores = Record<string, number>
