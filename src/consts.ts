export const SITE = {
  title: "Best Pictures",
  /** The header's link home. */
  name: "Mick Schroeder’s Best Pictures",
  description:
    "The best movies of the past 12 months, ranked every night by an AI critic.",
  url: "https://movies.mickschroeder.com",
  code: "https://github.com/mick-schroeder/movies.mickschroeder.com",
}

/** How many movies are in the standings (best-pictures.json). */
export const LIST_SIZE = 25

/** The first year with rankings: Steven Lu's archive starts Dec 2019. */
export const FIRST_YEAR = 2019

/** This site's first own night; earlier nights are Steven Lu's lists. */
export const FIRST_OWN_NIGHT = new Date("2026-11-24T00:00:00Z")
