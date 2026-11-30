// What the box keeps for a chat between visits: the unsent text (a draft per chat) and the queue (what was written while a
// reply ran, waiting to go), as the GPUI app keeps its queue in the preferences. A file is a browser `File` that cannot
// outlive the page, so a restored queue holds its texts only: a message that carried files comes back as its text.
// Storage can be blocked or full: every read and write is guarded, and the box works without it.

export interface QueuedDraft {
  text: string
  files: File[]
}

import { read, readJson, write, type Store } from "../../../platform/local-store"

const DRAFT = "zorel.draft."
const QUEUE = "zorel.queue."

/** The unsent text of a chat ("" when none). */
export const readDraft = (chatId: string, from?: Store): string => read(DRAFT + chatId, from) ?? ""

/** Keeps the text of a chat's box; an empty (or blank) one is dropped. */
export const writeDraft = (chatId: string, text: string, to?: Store): void => write(DRAFT + chatId, text.trim() ? text : null, to)

/** A chat's queue as it was saved (texts only, never an empty one). */
export function readQueue(chatId: string, from?: Store): QueuedDraft[] {
  const raw = readJson<unknown>(QUEUE + chatId, [], from)
  return Array.isArray(raw) ? raw.filter((t): t is string => typeof t === "string" && t.trim() !== "").map((text) => ({ text, files: [] })) : []
}

/** Saves a chat's queue after each change of it (an empty one is dropped). */
export const writeQueue = (chatId: string, queue: readonly QueuedDraft[], to?: Store): void =>
  write(QUEUE + chatId, queue.length ? JSON.stringify(queue.map((d) => d.text)) : null, to)
