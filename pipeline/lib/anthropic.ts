import { readFileSync } from "node:fs"
import Anthropic from "@anthropic-ai/sdk"
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod"
import type * as z from "zod"
import config from "../config.ts"

// Asks the AI model one question: the instructions in prompts/{prompt}.md (Markdown
// files, so they're easy to edit) and `input` as JSON. Returns its answer in `schema`.
export async function ask<T extends z.ZodType>(
  prompt: string,
  schema: T,
  input: unknown
): Promise<z.infer<T>> {
  const client = new Anthropic({ apiKey: config.ANTHROPIC_API_KEY })
  const response = await client.messages.parse({
    model: config.ANTHROPIC_MODEL,
    max_tokens: 16000,
    output_config: {
      effort: config.ANTHROPIC_EFFORT,
      format: zodOutputFormat(schema),
    },
    system: readFileSync(
      new URL(`../prompts/${prompt}.md`, import.meta.url),
      "utf8"
    ),
    messages: [{ role: "user", content: JSON.stringify(input) }],
  })

  console.log({
    prompt,
    model: response.model,
    stop_reason: response.stop_reason,
    input_tokens: response.usage.input_tokens,
    output_tokens: response.usage.output_tokens,
  })

  if (response.stop_reason !== "end_turn") {
    throw new Error(
      `${prompt}: the model stopped with "${response.stop_reason}" instead of answering`
    )
  }
  if (!response.parsed_output)
    throw new Error(`${prompt}: the model's answer didn't match the schema`)
  return response.parsed_output
}
