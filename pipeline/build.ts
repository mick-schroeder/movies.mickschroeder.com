// Writes tonight's data into ./public, where `astro build` publishes it:
//   best-pictures.json            tonight's standings (Steven Lu's format)
//   best-pictures-YYYYMMDD.json   each night's list, rewritten nightly from data/rankings.json
//   best-pictures-YYYY.json       each year's best movies, rewritten nightly (the year pages)
//   data/*.json                   the rankings, movie details, scores and log carried to tomorrow
//
// Everything is checked before anything is written, so a bad run
// leaves no output and the live site keeps yesterday's files.
//
// Usage:
//   pnpm build:data                  nightly build (needs TMDB, MDBList and Anthropic keys)
//   pnpm build:data --new-history    start the data if the live site has none yet, backfilled
//                                    from Steven Lu's nightly lists (first run only)
import { mkdirSync, writeFileSync } from "node:fs"
import config from "./config.ts"
import { editList, logChanges, writeNotes } from "./lib/curator.ts"
import * as data from "./lib/data.ts"
import validateList from "./lib/validate.ts"
import { backfill } from "./lib/stevenlu.ts"
import { getMovies, rankMovies } from "./rank.ts"
import { listYears, yearFilename, yearList } from "./lib/years.ts"

const OUTPUT_DIR = new URL("../public/", import.meta.url)

const today = new Date().toISOString().slice(0, 10)

const newHistory = process.argv.includes("--new-history")
const saved = await data.load({ allowMissing: newHistory })
const backfilled = saved ? null : await backfill(today)
const previous: data.Data = saved ?? {
  ...backfilled!,
  scores: {},
  log: [],
}
console.log({ history_nights: previous.rankings.length })

const before = data.latestList(previous)
const movies = await getMovies(before)
const { ranked, scores } = await rankMovies(movies, before, previous.scores)

// The scores put the movies in order; the curator decides which are on the list
const { list, reasons } = await editList(
  ranked,
  before,
  previous.log,
  previous.catalog
)
const updated = data.addNight(previous, today, list, scores)
updated.log = logChanges(
  previous.log,
  today,
  before,
  list.map(({ id }) => id),
  reasons
)

// The lists don't need the notes, so if this fails they still go out, and the
// movies get their notes tomorrow
try {
  updated.log = await writeNotes(updated.log, list)
} catch (error) {
  console.warn("No new notes tonight:", error)
}
data.validate(updated)

// Every night's list: each deploy replaces all the files, so none are kept from before
const lists = updated.rankings.map((night) => ({
  name: data.datedFilename(night.date),
  list: data.toList(night.ids, updated.catalog),
}))
for (const { name, list } of lists) {
  validateList(name, list, { min: 1, max: config.LIST_SIZE })
}
const tonight = lists.at(-1)!.list
validateList("best-pictures.json", tonight, {
  min: config.LIST_SIZE,
  max: config.LIST_SIZE,
})

// Every year's list, since a year's movies keep moving while they're still ranked
const years = listYears(updated.rankings).map((year) => ({
  name: yearFilename(year),
  list: data.toList(
    yearList(updated.rankings, updated.catalog, updated.scores, year),
    updated.catalog
  ),
}))
for (const { name, list } of years) {
  validateList(name, list)
}

// Everything passed: write it out
const write = (name: string, value: unknown) =>
  writeFileSync(new URL(name, OUTPUT_DIR), JSON.stringify(value))

mkdirSync(new URL("data/", OUTPUT_DIR), { recursive: true })
write(data.FILES.rankings, updated.rankings)
write(data.FILES.catalog, updated.catalog)
write(data.FILES.scores, updated.scores)
write(data.FILES.log, updated.log)
for (const { name, list } of [...lists, ...years]) write(name, list)
write("best-pictures.json", tonight)

console.log({
  movies: tonight.length,
  dated_files: lists.length,
  year_files: years.length,
  history_nights: updated.rankings.length,
  history_movies: Object.keys(updated.catalog).length,
})
