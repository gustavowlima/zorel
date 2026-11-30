// What the box keeps for a chat between visits: the unsent text (a draft per chat) and the queue (what was written while a
// reply ran, waiting to go), as the GPUI app keeps its queue in the preferences. A file is a browser `File` that cannot
// outlive the page, so a restored queue holds its texts only: a message that carried files comes back as its text.
// Storage can be blocked or full: every read and write is guarded, and the box works without it.

export interface QueuedDraft {
  text: string
  files: File[]
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">

const store = (): Store | undefined => {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

const DRAFT = "zorel.draft."
const QUEUE = "zorel.queue."

/** The unsent text of a chat ("" when none). */
export function readDraft(chatId: string, from: Store | undefined = store()): string {
  try {
    return from?.getItem(DRAFT + chatId) ?? ""
  } catch {
    return ""
  }
}

/** Keeps the text of a chat's box; an empty (or blank) one is dropped. */
export function writeDraft(chatId: string, text: string, to: Store | undefined = store()): void {
  try {
    if (text.trim()) to?.setItem(DRAFT + chatId, text)
    else to?.removeItem(DRAFT + chatId)
  } catch {
    // Storage is a convenience: a full or blocked one only loses the draft.
  }
}

/** A chat's queue as it was saved (texts only, never an empty one). */
export function readQueue(chatId: string, from: Store | undefined = store()): QueuedDraft[] {
  try {
    const raw: unknown = JSON.parse(from?.getItem(QUEUE + chatId) ?? "[]")
    return Array.isArray(raw) ? raw.filter((t): t is string => typeof t === "string" && t.trim() !== "").map((text) => ({ text, files: [] })) : []
  } catch {
    return []
  }
}

/** Saves a chat's queue after each change of it (an empty one is dropped). */
export function writeQueue(chatId: string, queue: readonly QueuedDraft[], to: Store | undefined = store()): void {
  try {
    if (queue.length) to?.setItem(QUEUE + chatId, JSON.stringify(queue.map((d) => d.text)))
    else to?.removeItem(QUEUE + chatId)
  } catch {
    // See writeDraft.
  }
}
