// The cursor over a selection's resize handles, from one table (handle id -> cursor) next to the handle hit-test. Pure: the
// input module writes the answer to the host's style (no React state on pointer move).
import type { Point, Rect } from "@zorel/board-core"
import { handleAt } from "./handles"

/** Handle id -> CSS cursor. Side handles (n, e, s, w) are listed for when they exist; an unknown id has no entry. */
export const HANDLE_CURSORS: Readonly<Record<string, string>> = {
  nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize", n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize",
  // Connector grabs (`grabKey`): the "+" dot, an end handle, the pill on a segment (it slides along its axis).
  plus: "crosshair", end: "grab", "bend-x": "ew-resize", "bend-y": "ns-resize", "bend-curve": "grab"
}
export const MOVE_CURSOR = "move"

export interface HoverInput {
  /** Box of the single resizable selection, or null (nothing selected, several, an arrow, read-only). */
  box: Rect | null
  p: Point
  zoom: number
  /** Whether the pointer rests on the selected element's body. */
  onBody: boolean
  /** The active tool's own cursor. */
  base: string
  /** The key of a connector grab under the pointer (`grabKey`); it wins over the box handles. */
  grab?: string | null
}

/** The cursor for a pointer position: a handle's resize cursor, else "move" over the selected body, else the tool's. */
export const hoverCursor = ({ box, p, zoom, onBody, base, grab: held }: HoverInput): string => {
  const grab = held ?? (box ? handleAt(box, p, zoom) : null)
  return (grab && HANDLE_CURSORS[grab]) ?? (onBody ? MOVE_CURSOR : base)
}
