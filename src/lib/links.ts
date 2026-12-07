import type { MovieSummary } from "@/lib/movies"

interface MovieLink {
  name: string
  url: string
  rating?: string | number | false | undefined
}

const percent = (value?: number) => value != null && `${value}%`

/** Where else to find a movie, best known first, with its rating there as that
 * site shows it. Most are built from its ids. */
export function movieLinks(movie: MovieSummary) {
  const { id, imdb_id, trailer_url, links = {}, ratings = {} } = movie
  const all: (false | "" | null | undefined | MovieLink)[] = [
    trailer_url && { name: "Trailer", url: trailer_url },
    { name: "TMDB", url: `https://www.themoviedb.org/movie/${id}` },
    {
      name: "IMDb",
      url: `https://www.imdb.com/title/${imdb_id}/`,
      rating: ratings.imdb?.toFixed(1),
    },
    {
      name: "Letterboxd",
      url: `https://letterboxd.com/tmdb/${id}/`,
      rating: ratings.letterboxd && (ratings.letterboxd / 2).toFixed(1),
    },
    { name: "MDBList", url: `https://mdblist.com/movie/${imdb_id}` },
    links.rottentomatoes && {
      name: "Rotten Tomatoes",
      url: links.rottentomatoes,
      rating: percent(ratings.rt_critics),
    },
    links.rottentomatoes &&
      ratings.rt_audience != null && {
        name: "RT audience",
        url: links.rottentomatoes,
        rating: percent(ratings.rt_audience),
      },
    links.metacritic && {
      name: "Metacritic",
      url: links.metacritic,
      rating: ratings.metacritic,
    },
    {
      name: "Trakt",
      url: `https://trakt.tv/search/tmdb/${id}?id_type=movie`,
    },
  ]
  return all.filter((link) => !!link)
}

/** A movie's page on this site: /title/tmdbid-title/. */
export function moviePath(movie: { id: number | string; title: string }) {
  const title = movie.title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
  return `/title/${movie.id}-${title}/`
}
