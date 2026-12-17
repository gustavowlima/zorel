// The person's recent custom colours, per editor kind, in this computer's local store (never in the artifact: it is a
// personal convenience, unlike the colours used in the artifact, which come from its content).
import { readJson, write, type Store } from "../../../platform/local-store"
import { normalizeCustomColor } from "./hex"

export const MAX_RECENT = 10
export const recentsKey = (kind: string): string => `zorel.colors.recent.${kind}`

/** `hex` first, without a duplicate, capped; an invalid colour leaves the list as it was. */
export const pushRecent = (list: readonly string[], hex: string, max = MAX_RECENT): string[] => {
  const c = normalizeCustomColor(hex)
  return c ? [c, ...list.filter((x) => x !== c)].slice(0, max) : [...list]
}

/** The saved list; anything unreadable or invalid is dropped. */
export const loadRecents = (kind: string, from?: Store): string[] => {
  const raw = readJson<unknown>(recentsKey(kind), [], from)
  return Array.isArray(raw) ? raw.flatMap((v) => normalizeCustomColor(v) ?? []).slice(0, MAX_RECENT) : []
}

/** Remembers a custom colour and returns the new list. */
export const saveRecent = (kind: string, hex: string, to?: Store): string[] => {
  const next = pushRecent(loadRecents(kind, to), hex)
  write(recentsKey(kind), JSON.stringify(next), to)
  return next
}
