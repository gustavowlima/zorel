// What the routines screen keeps between visits (apps/desktop routines/keep.rs; the GPUI client wrote a file in the
// config folder): a new routine's draft, a saved routine's unsaved steps and delivery with the version they were made
// on, and whether tools' arguments are edited as JSON. Browser storage that can't be read or written keeps nothing.
import type { Delivery } from "./delivery"
import type { Graph } from "./model"

const KEY = "zorel.routines.kept"

interface NewDraft { agentId: string; name: string; steps: Graph; delivery: Delivery }
/** Offered back only while the routine is still at the version they were made on. */
interface EditDraft { base: number | null; graph: Graph; delivery: Delivery }
export interface Kept {
  /** A new routine's draft ("" key: the one in progress). */
  new: Record<string, NewDraft>
  edits: Record<string, EditDraft>
  argsJson: boolean
}

const empty = (): Kept => ({ new: {}, edits: {}, argsJson: false })

export function load(storage: Pick<Storage, "getItem"> | undefined = safeStorage()): Kept {
  try {
    const raw = storage?.getItem(KEY)
    if (!raw) return empty()
    const v = JSON.parse(raw) as Partial<Kept>
    return { new: v.new && typeof v.new === "object" ? v.new : {}, edits: v.edits && typeof v.edits === "object" ? v.edits : {}, argsJson: v.argsJson === true }
  } catch {
    return empty() // a file that can't be read keeps nothing
  }
}

/** Writes `kept`; a failure is logged, never silent. */
export function save(kept: Kept, storage: Pick<Storage, "setItem"> | undefined = safeStorage()): void {
  try {
    storage?.setItem(KEY, JSON.stringify(kept))
  } catch (error) {
    console.error("routines: keeping drafts failed", error)
  }
}

function safeStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}
