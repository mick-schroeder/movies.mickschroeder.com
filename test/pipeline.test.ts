import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  applyChanges,
  logChanges,
  writeNotes,
} from "../pipeline/lib/curator.ts"
import * as data from "../pipeline/lib/data.ts"
import type { Movie } from "../pipeline/lib/types.ts"
import type { LogEntry } from "../src/lib/types.ts"
import validateList from "../pipeline/lib/validate.ts"
import config from "../pipeline/config.ts"
import {
  byScore,
  checkRatings,
  checkScores,
  hasTraction,
  standingScores,
} from "../pipeline/rank.ts"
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
    log: [],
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

  it("keeps the curator's log", () => {
    const log: LogEntry[] = [
      { date: "2026-11-22", id: 1, event: "added", text: "See it." },
    ]
    const d = data.addNight({ ...empty, log }, "2026-11-23", [movie(1)], {})
    assert.deepEqual(d.log, log)
    data.validate(d)
  })

  it("asks for no notes when every movie has one", async () => {
    const log: LogEntry[] = [
      { date: "2026-11-22", id: 1, event: "added", text: "See it." },
    ]
    assert.deepEqual(await writeNotes(log, [movie(1)]), log)
  })

  it("starts from this site's latest list, not Steven Lu's", () => {
    const lu = { ...night("2026-11-22", [1]), source: "stevenlu" as const }
    assert.deepEqual(data.latestList({ ...empty, rankings: [lu] }), [])
    assert.deepEqual(
      data.latestList({ ...empty, rankings: [lu, night("2026-11-23", [2])] }),
      [2]
    )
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

describe("curator", () => {
  const list = range(1, config.LIST_SIZE + 1)
  const challengers = range(101, 111)
  const swap = (add: number, remove: number | null, reason = "Better.") => ({
    add,
    remove,
    reason,
  })
  const apply = (from: number[], ...changes: ReturnType<typeof swap>[]) =>
    applyChanges(from, challengers, changes)

  it("leaves the list alone when the curator does", () => {
    assert.deepEqual([...apply(list).ids], list)
  })

  it("swaps a movie and keeps the reason", () => {
    const { ids, reasons } = apply(list, swap(105, 3))
    assert.ok(ids.has(105) && !ids.has(3))
    assert.equal(ids.size, config.LIST_SIZE)
    assert.deepEqual([...reasons], [[3, "Better."]])
  })

  it("skips changes that break the rules", () => {
    const { ids, reasons } = apply(
      list,
      swap(999, 1), // not a challenger
      swap(101, 999), // not on the list
      swap(102, null), // no open spot
      swap(103, 2, " "), // no reason
      swap(104, 3),
      swap(104, 4), // already added
      swap(105, 3), // already removed
      swap(106, 104) // only just added
    )
    assert.deepEqual([...reasons.keys()], [3])
    assert.deepEqual([...ids], [...list.filter((id) => id !== 3), 104])
  })

  it("makes at most three swaps", () => {
    const changes = [1, 2, 3, 4].map((id) => swap(100 + id, id))
    assert.deepEqual([...apply(list, ...changes).reasons.keys()], [1, 2, 3])
  })

  it("fills open spots with the curator's picks, then the best challengers", () => {
    const { ids, reasons } = apply(list.slice(3), swap(109, null, ""))
    assert.deepEqual([...ids].slice(-3), [109, 101, 102])
    assert.equal(ids.size, config.LIST_SIZE)
    assert.equal(reasons.size, 0)
  })

  it("logs the whole first list, then only what changes", () => {
    const entry = (
      date: string,
      id: number,
      event: LogEntry["event"],
      text: string | null = null
    ) => ({ date, id, event, text })
    const first = logChanges([], "2026-12-08", [1, 2], [1, 2], new Map())
    assert.deepEqual(first, [
      entry("2026-12-08", 1, "added"),
      entry("2026-12-08", 2, "added"),
    ])
    const quiet = logChanges(first, "2026-12-09", [1, 2], [2, 1], new Map())
    assert.deepEqual(quiet, first)

    const reasons = new Map([[1, "Better."]])
    const changed = logChanges(quiet, "2026-12-10", [1, 2], [3, 4], reasons)
    assert.deepEqual(changed.slice(2), [
      entry("2026-12-10", 1, "removed", "Better."),
      entry("2026-12-10", 2, "removed", "Turned a year old."),
      entry("2026-12-10", 3, "added"),
      entry("2026-12-10", 4, "added"),
    ])
    // A movie that comes back is logged again
    const back = logChanges(changed, "2026-12-11", [3, 4], [3, 4, 1], reasons)
    assert.deepEqual(back.slice(6), [entry("2026-12-11", 1, "added")])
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

  it("ranks scored movies by standing score, best first", () => {
    assert.deepEqual(
      byScore(movies([1, 2, 3, 4]), { 1: 60, 2: 90, 4: 75 }),
      movies([2, 4, 1])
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
