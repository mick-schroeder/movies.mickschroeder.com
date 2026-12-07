// The curator's notes: why each movie is on the list. Written after the ranking
// is final and never shown to the scoring call, so old opinions can't sway it.
import { readFileSync } from "node:fs"
import Anthropic from "@anthropic-ai/sdk"
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod"
import * as z from "zod"
import type { Note } from "../../src/lib/types.ts"
import config from "../config.ts"
import type { Movie } from "./types.ts"

const PROMPT_PATH = new URL("../prompts/curator-notes.md", import.meta.url)
// How many of its latest notes the curator sees, so it doesn't repeat itself
const RECENT_NOTES = 25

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

const Answer = z.strictObject({
  notes: z.array(z.strictObject({ id: z.int(), text: z.string() })),
})

/** Notes on the movies in `ranked` that have none yet. `notes` is every earlier
 * one, oldest first. A movie the AI skips gets its note another night. */
export async function writeNotes(
  date: string,
  ranked: Movie[],
  notes: Note[]
): Promise<Note[]> {
  const noted = new Set(notes.map((note) => note.id))
  const due = ranked.filter((movie) => !noted.has(movie.id))
  if (!due.length) return []

  const input = {
    recent_notes: notes.slice(-RECENT_NOTES).map((note) => note.text),
    movies: due.map((movie) =>
      Object.fromEntries(
        FIELDS.filter((key) => movie[key] != null).map((key) => [
          key,
          movie[key],
        ])
      )
    ),
  }

  const client = new Anthropic({ apiKey: config.ANTHROPIC_API_KEY })
  const response = await client.messages.parse({
    model: config.ANTHROPIC_MODEL,
    max_tokens: 16000,
    output_config: {
      effort: config.ANTHROPIC_EFFORT,
      format: zodOutputFormat(Answer),
    },
    system: readFileSync(PROMPT_PATH, "utf8"),
    messages: [{ role: "user", content: JSON.stringify(input) }],
  })
  if (response.stop_reason !== "end_turn" || !response.parsed_output) {
    throw new Error(`The curator stopped with "${response.stop_reason}"`)
  }

  const texts = new Map(
    response.parsed_output.notes.map(({ id, text }) => [id, text.trim()])
  )
  return due.flatMap(({ id }) => {
    const text = texts.get(id)
    return text ? [{ id, date, text }] : []
  })
}
