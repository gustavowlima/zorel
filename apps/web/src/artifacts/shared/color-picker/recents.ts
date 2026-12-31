// The colours the person used lately, per editor kind, in this computer's local store (never in the artifact: a file says which
// colours it has, not when each was picked). They order the document's own colours and keep a custom one at hand for the next.
import { readJson, write, type Store } from "../../../platform/local-store"
import { normalizeCustomColor } from "./hex"

export const MAX_RECENT = 24
export const recentsKey = (kind: string): string => `zorel.colors.recent.${kind}`
/** What can be remembered: a palette id ("yellow") or a hex. */
const known = (value: unknown): string | null => (typeof value === "string" && /^[a-z]+$/.test(value) ? value : normalizeCustomColor(value as string))

/** `value` first, without a duplicate, capped; an invalid colour leaves the list as it was. */
export const pushRecent = (list: readonly string[], value: string, max = MAX_RECENT): string[] => {
  const c = known(value)
  return c ? [c, ...list.filter((x) => x !== c)].slice(0, max) : [...list]
}

/** The saved list; anything unreadable or invalid is dropped. */
export const loadRecents = (kind: string, from?: Store): string[] => {
  const raw = readJson<unknown>(recentsKey(kind), [], from)
  return Array.isArray(raw) ? raw.flatMap((v) => known(v) ?? []).slice(0, MAX_RECENT) : []
}

/** Remembers a colour that was used and returns the new list. */
export const saveRecent = (kind: string, value: string, to?: Store): string[] => {
  const next = pushRecent(loadRecents(kind, to), value)
  write(recentsKey(kind), JSON.stringify(next), to)
  return next
}

/** The document's colours, the last used first; the ones not used lately keep their order (the most common first). */
export const byRecent = (used: readonly string[], recents: readonly string[]): string[] => {
  const place = (c: string) => { const at = recents.indexOf(c); return at < 0 ? recents.length : at }
  return [...used].sort((a, b) => place(a) - place(b))
}
