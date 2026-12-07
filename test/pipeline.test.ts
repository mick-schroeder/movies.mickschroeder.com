import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { writeNotes } from "../pipeline/lib/curator.ts"
import * as data from "../pipeline/lib/data.ts"
import type { Movie } from "../pipeline/lib/types.ts"
import type { Catalog } from "../src/lib/types.ts"
import validateList from "../pipeline/lib/validate.ts"
import config from "../pipeline/config.ts"
import {
  checkRatings,
  checkScores,
  hasTraction,
  pickTop,
  standingScores,
} from "../pipeline/rank.ts"
import { listUpdates } from "../src/lib/updates.ts"
import { listYears, yearList } from "../pipeline/lib/years.ts"

const range = (from: number, to: number, step = 1) =>
  Array.from(
    { length: Math.abs((to - from) / step) },
    (_, i) => from + i * step
  )

describe("data", () => {
  const movie = (id: number): Movie => ({
    id,
    tmdb_id: id,
    title: `Movie ${id}`,
    imdb_id: `tt${id}`,
    poster_url: null,
    release_date: "2026-01-01",
    genres: ["drama"],
    runtime: 120,
    trailer_url: null,
  })
  const night = (date: string, ids: number[]) => ({ date, ids })
  const empty: data.Data = {
    rankings: [],
    catalog: {},
    scores: {},
    notes: [],
  }

  it("adds a night and keeps movie details", () => {
    let d = data.addNight(empty, "2026-11-22", [movie(1), movie(2)], {
      1: 80,
      2: 70,
    })
    d = data.addNight(d, "2026-11-23", [movie(2), movie(3)], { 2: 75, 3: 60 })

    assert.deepEqual(d.rankings, [
      night("2026-11-22", [1, 2]),
      night("2026-11-23", [2, 3]),
    ])
    assert.deepEqual(Object.keys(d.catalog), ["1", "2", "3"])
    assert.deepEqual(d.scores, { 2: 75, 3: 60 })
    data.validate(d)
  })

  it("keeps the ratings a movie has", () => {
    const rated = { ...movie(1), imdb_rating: 8.3, metacritic_score: null }
    const d = data.addNight(empty, "2026-11-23", [rated, movie(2)], {})
    assert.deepEqual(d.catalog[1]?.ratings, { imdb: 8.3 })
    assert.equal(d.catalog[2]?.ratings, undefined)
    data.validate(d)
  })

  it("keeps the curator's notes", () => {
    const notes = [{ id: 1, date: "2026-11-22", text: "See it." }]
    const d = data.addNight({ ...empty, notes }, "2026-11-23", [movie(1)], {})
    assert.deepEqual(d.notes, notes)
    data.validate(d)
  })

  it("asks for no notes when every movie has one", async () => {
    const notes = [{ id: 1, date: "2026-11-22", text: "See it." }]
    assert.deepEqual(await writeNotes("2026-11-23", [movie(1)], notes), [])
  })

  it("replaces the night on a rerun", () => {
    let d = data.addNight(empty, "2026-11-23", [movie(1)], {})
    d = data.addNight(d, "2026-11-23", [movie(2)], {})
    assert.deepEqual(d.rankings, [night("2026-11-23", [2])])
  })

  it("lists a night in Steven Lu's format", () => {
    const d = data.addNight(empty, "2026-11-23", [movie(2), movie(1)], {})
    const list = data.toList(d.rankings[0]!.ids, d.catalog)
    validateList("best-pictures-20261123.json", list)
    assert.deepEqual(list[0], {
      title: "Movie 2",
      tmdb_id: 2,
      imdb_id: "tt2",
      poster_url: null,
      genres: ["drama"],
    })
    assert.equal(
      data.datedFilename("2026-11-23"),
      "best-pictures-20261123.json"
    )
  })

  it("rejects bad data", () => {
    const catalog = {
      1: {
        title: "A",
        imdb_id: "tt1",
        poster_url: null,
        release_date: null,
        genres: [],
        runtime: null,
        trailer_url: null,
      },
    }
    const bad = (d: Partial<data.Data>) => ({ ...empty, ...d })
    assert.throws(
      () =>
        data.validate(
          bad({
            rankings: [night("2026-03-02", [1]), night("2026-03-01", [1, 1])],
            catalog,
          })
        ),
      /out of order/
    )
    assert.throws(
      () => data.validate(bad({ rankings: [night("2026-03-01", [7])] })),
      /no movie details/
    )
    assert.throws(
      () => data.validate(bad({ scores: { 1: "high" as unknown as number } })),
      /scores/
    )
  })
})

describe("updates", () => {
  const released = (release_date: string) =>
    ({ title: "", release_date }) as Catalog[string]
  const catalog = {
    1: released("2026-06-01"),
    2: released("2025-11-26"),
    3: released("2026-06-01"),
  }

  it("logs what came and went, newest first, skipping quiet nights", () => {
    const nights = [
      { date: "2026-11-23", ids: [3], source: "stevenlu" as const },
      { date: "2026-11-25", ids: [1, 2] },
      { date: "2026-11-26", ids: [1, 2] },
      { date: "2026-11-27", ids: [3] },
      { date: "2026-11-28", ids: [3, 1] },
    ]
    const none = { added: [], returned: [], outranked: [], agedOut: [] }
    assert.deepEqual(listUpdates(nights, catalog), [
      { ...none, date: "2026-11-28", returned: [1] },
      {
        ...none,
        date: "2026-11-27",
        added: [3],
        outranked: [1],
        agedOut: [2],
      },
    ])
  })

  it("has none before a second night", () => {
    assert.deepEqual(listUpdates([], catalog), [])
    assert.deepEqual(
      listUpdates([{ date: "2026-11-25", ids: [1] }], catalog),
      []
    )
  })
})

describe("standings", () => {
  const movies = (ids: number[]) => ids.map((id) => ({ id }))

  it("scores a movie with enough TMDB or IMDb votes", () => {
    const movie = (vote_count: number, imdb_votes: number | null) =>
      ({ id: 1, title: "", vote_count, imdb_votes }) as Movie
    assert.ok(hasTraction(movie(config.MIN_VOTES, null)))
    assert.ok(hasTraction(movie(132, config.MIN_IMDB_VOTES)))
    assert.ok(
      !hasTraction(movie(config.MIN_VOTES - 1, config.MIN_IMDB_VOTES - 1))
    )
  })

  it("blends tonight into the standing score", () => {
    // SMOOTHING 0.25: 0.25 * 100 + 0.75 * 60 = 70
    assert.deepEqual(standingScores(movies([1]), { 1: 100 }, { 1: 60 }), {
      1: 70,
    })
  })

  it("starts a new movie at tonight's score and keeps a skipped movie's standing", () => {
    assert.deepEqual(
      standingScores(movies([1, 2, 3]), { 1: 88 }, { 2: 64.5 }),
      { 1: 88, 2: 64.5 }
    )
  })

  it("keeps the last score of movies that left the pool", () => {
    assert.deepEqual(standingScores(movies([1]), { 1: 50 }, { 1: 50, 9: 99 }), {
      1: 50,
      9: 99,
    })
  })

  it("takes the top LIST_SIZE by standing score, best first", () => {
    const all = movies(range(1, 41))
    const scores = Object.fromEntries(all.map((m) => [m.id, m.id]))
    assert.deepEqual(
      pickTop(all, scores).ranked.map((m) => m.id),
      range(40, 40 - config.LIST_SIZE, -1)
    )
  })

  it("stops when most movies have no ratings", () => {
    const rated = (imdb_rating: number | null) =>
      ({ imdb_rating }) as unknown as Movie
    checkRatings([rated(7), rated(6), rated(null)])
    assert.throws(
      () => checkRatings([rated(7), rated(null), rated(null)]),
      /MDBList/
    )
  })

  it("stops when tonight's scores are flat or mostly missing", () => {
    const all = movies([1, 2, 3, 4])
    checkScores(all, { 1: 90, 2: 70, 3: 40, 4: 20 })
    assert.throws(
      () => checkScores(all, { 1: 80, 2: 79, 3: 81, 4: 80 }),
      /span/
    )
    assert.throws(() => checkScores(all, { 1: 90 }), /scored only/)
  })
})

describe("best-pictures.json", () => {
  const good = {
    title: "A",
    tmdb_id: 1,
    imdb_id: "tt1",
    poster_url: null,
    genres: [],
  }

  it("accepts the v1 format", () => {
    validateList("best-pictures.json", [good], { min: 1, max: 1 })
  })

  it("rejects extra fields and bad ids", () => {
    assert.throws(
      () => validateList("best-pictures.json", [{ ...good, score: 9 }]),
      /Unrecognized key: "score"/
    )
    assert.throws(
      () => validateList("best-pictures.json", [{ ...good, imdb_id: null }]),
      /bad imdb_id/
    )
  })
})

describe("year lists", () => {
  const movie = (release_date: string | null) => ({
    title: "M",
    imdb_id: "tt1",
    poster_url: null,
    release_date,
    genres: [],
    runtime: null,
    trailer_url: null,
  })
  const catalog = {
    1: movie("2025-12-20"),
    2: movie("2026-03-01"),
    3: movie("2026-11-01"),
    4: movie(null),
  }
  const lu = (date: string, ids: number[]) => ({
    date,
    ids,
    source: "stevenlu" as const,
  })

  it("lists a year's releases over their whole run, by points before scoring began", () => {
    const rankings = [
      lu("2025-12-30", [1]),
      lu("2026-01-05", [1, 2]),
      lu("2026-01-06", [2, 1]),
      lu("2026-01-07", [2, 4]),
    ]
    assert.deepEqual(yearList(rankings, catalog, {}, 2025), [1])
    // 4 has no release date, so it counts in the year it was first ranked
    assert.deepEqual(yearList(rankings, catalog, {}, 2026), [2, 4])
  })

  it("ranks by standing score from the first year this site scored", () => {
    const rankings = [
      lu("2026-03-02", [2]),
      { date: "2026-11-24", ids: [3, 2] },
    ]
    assert.deepEqual(
      yearList(rankings, catalog, { 2: 70, 3: 90 }, 2026),
      [3, 2]
    )
  })

  it("has a list for every year up to the latest night's", () => {
    const years = listYears([lu("2026-01-01", [1])])
    assert.equal(years[0], 2019)
    assert.equal(years.at(-1), 2026)
  })

  it("starts a new year empty on Jan 1, while last year keeps its movies", () => {
    const rankings = [
      { date: "2026-12-31", ids: [3, 2] },
      { date: "2027-01-01", ids: [3, 2] },
    ]
    const scores = { 2: 70, 3: 90 }
    assert.equal(listYears(rankings).at(-1), 2027)
    assert.deepEqual(yearList(rankings, catalog, scores, 2027), [])
    assert.deepEqual(yearList(rankings, catalog, scores, 2026), [3, 2])
    validateList("best-pictures-2027.json", [])
  })
})
