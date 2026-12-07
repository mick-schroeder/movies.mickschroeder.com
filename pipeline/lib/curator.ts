// The AI curator: decides which movies are on the list, and writes the log of what
// it added and removed, and why.
import * as z from "zod"
import type { Catalog, LogEntry } from "../../src/lib/types.ts"
import config from "../config.ts"
import { ask } from "./anthropic.ts"
import type { Movie } from "./types.ts"

// How many movies off the list the curator weighs against those on it
const CHALLENGERS = 15
const MAX_SWAPS = 3
// How much of its own log the curator sees, so it stays consistent
const RECENT_CHANGES = 30
const RECENT_NOTES = 25
// Notes written at once. With many more, they come out flat and alike.
const NOTES_BATCH = 5

// What the curator knows about a movie. Budget, revenue and TMDB's votes are left
// out: in samples it ignored the money and mistook TMDB's votes for critics'.
const FIELDS = [
  "id",
  "title",
  "overview",
  "release_date",
  "genres",
  "runtime",
  "directors",
  "top_actors",
  "production_companies",
  "rt_score",
  "metacritic_score",
  "rt_audience_score",
  "imdb_rating",
  "imdb_votes",
  "letterboxd_rating",
  "letterboxd_votes",
] as const

const describe = (movie: Movie) =>
  Object.fromEntries(
    FIELDS.filter((key) => movie[key] != null).map((key) => [key, movie[key]])
  )

const Change = z.strictObject({
  add: z.int(),
  remove: z.int().nullable(),
  reason: z.string(),
})
export type Change = z.infer<typeof Change>

/** Tonight's list, best first. `ranked` is every movie that could be on it, best
 * first; `before` is last night's list. A listed movie missing from `ranked` is
 * over a year old. `reasons` says why each swapped movie left. */
export async function editList(
  ranked: Movie[],
  before: number[],
  log: LogEntry[],
  catalog: Catalog
) {
  // The very first list is the highest-scored movies
  const start = before.length
    ? before
    : ranked.slice(0, config.LIST_SIZE).map(({ id }) => id)
  const list = ranked.filter(({ id }) => start.includes(id))
  const open = config.LIST_SIZE - list.length
  const challengers = ranked
    .filter(({ id }) => !start.includes(id))
    .slice(0, CHALLENGERS + open)

  // If this fails the list still goes out, with any open spots filled by score
  let changes: Change[] = []
  try {
    const answer = await ask(
      "edit-list",
      z.strictObject({ changes: z.array(Change) }),
      {
        open_spots: open,
        log: log.slice(-RECENT_CHANGES).map(({ date, id, event, text }) => ({
          date,
          [event]: catalog[id]?.title,
          why: text,
        })),
        list: list.map(describe),
        challengers: challengers.map(describe),
      }
    )
    changes = answer.changes
    console.log({ changes })
  } catch (error) {
    console.warn("The curator made no changes tonight:", error)
  }

  const { ids, reasons } = applyChanges(
    list.map(({ id }) => id),
    challengers.map(({ id }) => id),
    changes
  )
  return { list: ranked.filter(({ id }) => ids.has(id)), reasons }
}

/** Makes the curator's changes, skipping any that break the rules, then fills the
 * spots still open with the best challengers. */
export function applyChanges(
  list: number[],
  challengers: number[],
  changes: Change[]
) {
  const ids = new Set(list)
  const reasons = new Map<number, string>()
  for (const { add, remove, reason } of changes) {
    if (!challengers.includes(add) || ids.has(add)) continue
    if (remove === null) {
      if (ids.size < config.LIST_SIZE) ids.add(add)
    } else if (
      list.includes(remove) &&
      ids.has(remove) &&
      reason.trim() &&
      reasons.size < MAX_SWAPS
    ) {
      ids.delete(remove)
      ids.add(add)
      reasons.set(remove, reason.trim())
    }
  }
  for (const id of challengers) {
    if (ids.size < config.LIST_SIZE) ids.add(id)
  }
  return { ids, reasons }
}

/** The log with tonight's changes. Every listed movie ends up with an entry for
 * joining, so the first night logs the whole list. */
export function logChanges(
  log: LogEntry[],
  date: string,
  before: number[],
  list: number[],
  reasons: Map<number, string>
): LogEntry[] {
  const isLogged = (id: number) =>
    log.findLast((entry) => entry.id === id)?.event === "added"
  return [
    ...log,
    ...before
      .filter((id) => !list.includes(id))
      .map((id) => ({
        date,
        id,
        event: "removed" as const,
        text: reasons.get(id) ?? "Turned a year old.",
      })),
    ...list
      .filter((id) => !isLogged(id))
      .map((id) => ({ date, id, event: "added" as const, text: null })),
  ]
}

/** The log with a note on each listed movie that joined without one: tonight's, and
 * any the AI skipped on an earlier night. */
export async function writeNotes(
  log: LogEntry[],
  list: Movie[]
): Promise<LogEntry[]> {
  const latest = (id: number) => log.findLast((entry) => entry.id === id)
  const due = list.filter(({ id }) => latest(id)?.text === null)
  const recent = log.flatMap(({ event, text }) =>
    event === "added" && text ? [text] : []
  )
  const texts = new Map<LogEntry | undefined, string>()
  for (let i = 0; i < due.length; i += NOTES_BATCH) {
    const { notes } = await ask(
      "curator-notes",
      z.strictObject({
        notes: z.array(z.strictObject({ id: z.int(), text: z.string() })),
      }),
      {
        recent_notes: recent.slice(-RECENT_NOTES),
        movies: due.slice(i, i + NOTES_BATCH).map(describe),
      }
    )
    for (const { id, text } of notes) {
      const entry = latest(id)
      if (entry?.text !== null || !text.trim()) continue
      texts.set(entry, text.trim())
      recent.push(text.trim())
    }
  }
  return log.map((entry) => ({
    ...entry,
    text: texts.get(entry) ?? entry.text,
  }))
}
