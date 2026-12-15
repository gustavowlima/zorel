// What the list was showing when an artifact was opened in full (filters, scroll, which card), so coming back (the top bar's
// arrow, the browser's back, the "Artefatos" crumb) finds it as it was. Held for the page's life, not stored.
import type { ViewMode } from "./artifact-list"
import type { Chip, OwnerFilter, Sort } from "./rules"

export interface ListMemory {
  q: string
  chip: Chip | null
  owner: OwnerFilter
  sort?: Sort
  trashed: boolean
  /** The "Document tables" chip: only the tables that documents own. */
  owned?: boolean
  mode?: ViewMode
  scroll: number
  /** The card that had focus: it gets it back. */
  focusId: string | null
}

const EMPTY: ListMemory = { q: "", chip: null, owner: "all", trashed: false, scroll: 0, focusId: null }
let kept: ListMemory = EMPTY

export const recall = (): ListMemory => kept
export const remember = (patch: Partial<ListMemory>) => void (kept = { ...kept, ...patch })
export const forget = () => void (kept = EMPTY)
