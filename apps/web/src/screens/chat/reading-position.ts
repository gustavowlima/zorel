// Where a chat was last read, kept on this computer like the unsent text (drafts.ts): the first row on screen and how far
// into it, or "at the end" (the chat then opens following the latest row, as a new one does). The row is named by its key,
// not by a scroll distance: rows that arrive at the tail, or measure differently the next time, don't move the place.
// Storage can be blocked or full: every read and write is guarded, and the chat opens at the end without it.
import { readJson, write, type Store } from "../../platform/local-store"

export type Reading = { atEnd: true } | { atEnd: false; key: string; offset: number }

const READING = "zorel.reading."

/** The saved place of a chat, or undefined when none (or unreadable). */
export function readReading(chatId: string, from?: Store): Reading | undefined {
  const raw = readJson<unknown>(READING + chatId, null, from)
  if (typeof raw !== "object" || raw === null) return undefined
  const { atEnd, key, offset } = raw as Record<string, unknown>
  if (atEnd === true) return { atEnd: true }
  return atEnd === false && typeof key === "string" && key !== "" && typeof offset === "number" && Number.isFinite(offset) && offset >= 0 ? { atEnd: false, key, offset } : undefined
}

/** Keeps a chat's place; the end is the default, so it removes the entry. */
export const writeReading = (chatId: string, reading: Reading, to?: Store): void => write(READING + chatId, reading.atEnd ? null : JSON.stringify(reading), to)

/** Forgets the places of chats that are gone (the ones not in `keep`): a deleted chat leaves nothing behind in storage. */
export function pruneReadings(keep: ReadonlySet<string>, from?: Pick<Storage, "key" | "length" | "removeItem">): void {
  try {
    const store = from ?? globalThis.localStorage
    const gone: string[] = []
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i)
      if (key?.startsWith(READING) && !keep.has(key.slice(READING.length))) gone.push(key)
    }
    for (const key of gone) store.removeItem(key)
  } catch (error) {
    console.warn("old reading places were not removed", error)
  }
}

/**
 * The place to keep for the first content on screen (`anchor`, from the list). Only a message's key is kept: the keys of notes
 * (`note-<n>`) and of the live reply (its turn) do not outlive the moment. Content in another row is kept as the message above it.
 */
export function placeOf(anchor: { key: string; offset: number } | undefined, rows: ReadonlyArray<{ key: string; kind: string }>): Reading | undefined {
  const at = anchor ? rows.findIndex((row) => row.key === anchor.key) : -1
  if (!anchor || at < 0) return undefined
  for (let i = at; i >= 0; i--) {
    const row = rows[i]!
    if (row.kind === "message") return { atEnd: false, key: row.key, offset: i === at ? Math.max(0, anchor.offset) : 0 }
  }
  return undefined
}
