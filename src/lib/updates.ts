// The update log: the movies that came and went each night, from the rankings.
import { DAYS_BACK } from "../consts.ts"
import type { Catalog, RankDay } from "./types.ts"

export interface Update {
  date: string // YYYY-MM-DD
  /** On the list for the first time, best first. */
  added: number[]
  /** Back after dropping off, best first. */
  returned: number[]
  /** Dropped for higher-ranked movies. */
  outranked: number[]
  /** Dropped for being more than a year old. */
  agedOut: number[]
}

/** Every night the list changed, newest first, since this site's own first night. */
export function listUpdates(rankings: RankDay[], catalog: Catalog): Update[] {
  const nights = rankings.filter((night) => night.source !== "stevenlu")
  const seen = new Set(nights[0]?.ids)
  return nights
    .slice(1)
    .map(({ date, ids }, i) => {
      const before = nights[i]!.ids
      const oldest = new Date(Date.parse(date) - DAYS_BACK * 86400000)
        .toISOString()
        .slice(0, 10)
      const isOld = (id: number) => (catalog[id]?.release_date ?? date) < oldest
      const came = ids.filter((id) => !before.includes(id))
      const left = before.filter((id) => !ids.includes(id))
      const update = {
        date,
        added: came.filter((id) => !seen.has(id)),
        returned: came.filter((id) => seen.has(id)),
        outranked: left.filter((id) => !isOld(id)),
        agedOut: left.filter(isOld),
      }
      for (const id of came) seen.add(id)
      return update
    })
    .filter(
      ({ added, returned, outranked, agedOut }) =>
        [...added, ...returned, ...outranked, ...agedOut].length > 0
    )
    .toReversed()
}
