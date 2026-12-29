// What the box keeps for a chat between visits: the unsent text (a draft per chat) and the queue (what was written while a
// reply ran, waiting to go), as the GPUI app keeps its queue in the preferences. A file is a browser `File` that cannot
// outlive the page, so a restored queue holds its texts only: a message that carried files comes back as its text.
// Storage can be blocked or full: every read and write is guarded, and the box works without it.

export interface QueuedDraft {
  text: string
  files: File[]
  /** Set on its first try and kept: the engine drops a repeat, so a try whose answer got lost isn't posted twice. */
  clientId?: string
}

import { read, readJson, write, type Store } from "../../../platform/local-store"

const DRAFT = "zorel.draft."
const QUEUE = "zorel.queue."

/** The unsent text of a chat ("" when none). */
export const readDraft = (chatId: string, from?: Store): string => read(DRAFT + chatId, from) ?? ""

/** Keeps the text of a chat's box; an empty (or blank) one is dropped. */
export const writeDraft = (chatId: string, text: string, to?: Store): void => write(DRAFT + chatId, text.trim() ? text : null, to)

/** A chat's queue as it was saved (texts, with the id of those already tried; never an empty one). */
export function readQueue(chatId: string, from?: Store): QueuedDraft[] {
  const raw = readJson<unknown>(QUEUE + chatId, [], from)
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const { text, clientId } = typeof item === "string" ? { text: item, clientId: undefined } : ((item ?? {}) as Partial<QueuedDraft>)
    if (typeof text !== "string" || text.trim() === "") return []
    return [{ text, files: [], ...(typeof clientId === "string" ? { clientId } : {}) }]
  })
}

/** Saves a chat's queue after each change of it (an empty one is dropped). */
export const writeQueue = (chatId: string, queue: readonly QueuedDraft[], to?: Store): void =>
  write(QUEUE + chatId, queue.length ? JSON.stringify(queue.map((d) => (d.clientId ? { text: d.text, clientId: d.clientId } : d.text))) : null, to)
