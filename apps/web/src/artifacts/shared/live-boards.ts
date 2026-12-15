// The boards that are open right now, by artifact id: what the shell needs to export a board as it is on screen (the saved
// bytes may be older than the live room, or not exist yet). The board editor registers itself while it is mounted.
import type { Board } from "@zorel/board-core"

interface Open { read: () => Board; selection: () => ReadonlySet<string> }
const open = new Map<string, Open>()

/** Registers the board of `id` (and, optionally, its selection); returns the function that removes it. */
export const registerLiveBoard = (id: string, read: () => Board, selection: () => ReadonlySet<string> = () => new Set()): (() => void) => {
  const entry = { read, selection }
  open.set(id, entry)
  return () => { if (open.get(id) === entry) open.delete(id) }
}

/** The board as it is now, or null when it is not open. */
export const liveBoard = (id: string): Board | null => open.get(id)?.read() ?? null

/** The ids selected on the open board of `id` (empty when it is not open or nothing is selected). */
export const liveSelection = (id: string): ReadonlySet<string> => open.get(id)?.selection() ?? new Set()
