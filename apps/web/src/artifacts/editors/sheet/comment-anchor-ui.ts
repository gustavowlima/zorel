// What the comments UI needs of the sheet, as the sheet's entry of `ANCHOR_UI` (comments/anchor-ui.ts): what a thread points at,
// the words kept for a gone target, and the editor's handle (selection, locate, reading order, where a cell is now).
import type { AnchorUi } from "../../comments/anchor-ui"
import { m } from "./messages"

export const sheetAnchorUi: AnchorUi = {
  label: () => m("anchorCell"),
  // "B4 · Revenue": where the cell is now (it moves with inserts and sorts) and what it said when the thread began.
  quote: (anchor, handle) => {
    const said = anchor.kind === "sheet" ? anchor.quote : undefined
    const place = handle?.place?.(anchor)
    return place && said ? `${place} · ${said}` : (place ?? said)
  },
  current: (handle) => handle?.selection?.() ?? null,
  locate: (handle, thread) => handle?.locate?.(thread) ?? false,
  rank: (handle, anchor) => handle?.rank?.(anchor)
}
