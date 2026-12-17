// What the comments UI needs of the board, as the board's entry of `ANCHOR_UI` (comments/anchor-ui.ts): what a thread points at,
// the text kept for a gone target, and the editor's handle read through the controller (selection, locate, reading order).
import type { AnchorUi, CommentHandle } from "../../comments/anchor-ui"
import type { BoardController } from "./controller"
import { m } from "./messages"

export const boardAnchorUi: AnchorUi = {
  label: () => m("anchorElement"),
  quote: (anchor) => (anchor.kind === "board" ? anchor.quote : undefined),
  current: (handle) => handle?.selection?.() ?? null,
  locate: (handle, thread) => handle?.locate?.(thread) ?? false,
  rank: (handle, anchor) => handle?.rank?.(anchor)
}

/** The handle the board gives the comments host (`register`): what is selected, where a thread is, and reading order. */
export const boardHandle = (c: BoardController, focus: () => void): CommentHandle => ({
  selection: () => c.selectionAnchor(),
  locate: (thread) => thread.anchor.kind === "board" && c.locate(thread.anchor),
  rank: (anchor) => (anchor.kind === "board" ? c.rank(anchor) : undefined),
  focus
})
