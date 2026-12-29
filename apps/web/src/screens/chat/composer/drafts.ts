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

/** Each chat's box as last seen, for the session: its files live only here. `why`: a failure still to be said there. */
const held = new Map<string, { draft: QueuedDraft; why?: string | undefined }>()
type Receive = (draft: QueuedDraft, why: string) => void
const shown = new Map<string, Receive>()

export const heldFiles = (chatId: string): File[] => held.get(chatId)?.draft.files ?? []

export function holdDraft(chatId: string, draft: QueuedDraft): void {
  writeDraft(chatId, draft.text)
  if (draft.text || draft.files.length) held.set(chatId, { draft, why: held.get(chatId)?.why })
  else held.delete(chatId)
}

/** The box of a chat on screen; it hears at once of a send that failed while it was away. */
export function onRecover(chatId: string, receive: Receive): () => void {
  shown.set(chatId, receive)
  const kept = held.get(chatId)
  if (kept?.why) {
    receive(kept.draft, kept.why)
    delete kept.why
  }
  return () => void shown.delete(chatId)
}

/** A message that wasn't sent goes back to its chat's box, ahead of anything written there since. */
export function recover(chatId: string, failed: QueuedDraft, why: string): void {
  const since = held.get(chatId)?.draft ?? { text: readDraft(chatId), files: [] }
  const back = { text: [failed.text, since.text].filter(Boolean).join("\n\n"), files: [...failed.files, ...since.files] }
  writeDraft(chatId, back.text)
  const receive = shown.get(chatId)
  held.set(chatId, { draft: back, why: receive ? undefined : why })
  receive?.(back, why)
}
