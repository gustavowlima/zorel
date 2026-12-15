// The one answer to "may this element be changed?" (moved, resized, edited, deleted, restyled): it is locked itself, or it sits
// in a frame locked `all`. A frame locked `background` freezes only the frame. Every gesture, menu and agent op asks here.
import type { Board, BoardElement } from "./types.ts"

export const isLocked = (el: BoardElement, board: Pick<Board, "elements">): boolean =>
  !!el.locked || (!!el.frameId && board.elements.find((e) => e.id === el.frameId)?.locked === "all")
