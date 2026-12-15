// What the comments UI needs of the table, as the table's entry of `ANCHOR_UI` (comments/anchor-ui.ts): what a thread points at,
// the text kept for a gone record, and the editor's handle (selection, locate, reading order) which `useTableComments` registers.
import type { AnchorUi } from "../../comments/anchor-ui"
import { m } from "./messages"

export const tableAnchorUi: AnchorUi = {
  label: () => m("anchorRecord"),
  quote: (anchor) => (anchor.kind === "table" ? anchor.quote : undefined),
  current: (handle) => handle?.selection?.() ?? null,
  locate: (handle, thread) => handle?.locate?.(thread) ?? false,
  rank: (handle, anchor) => handle?.rank?.(anchor)
}
