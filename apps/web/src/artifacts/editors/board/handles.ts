// Resize handles of a selected shape, pure: where they sit, which one a point grabs, and the box after a drag.
import type { Point, Rect } from "@zorel/board-core"

export type HandleId = "nw" | "ne" | "sw" | "se"
export const HANDLE_IDS: readonly HandleId[] = ["nw", "ne", "sw", "se"]
export const MIN_SIZE = 24
/** Half the side of a handle's hit area, in screen pixels. */
const GRAB = 8

export const handlePoint = (r: Rect, h: HandleId): Point => ({ x: h.endsWith("w") ? r.x : r.x + r.w, y: h.startsWith("n") ? r.y : r.y + r.h })

/** The handle under a world point; the grab area is constant on screen, so it shrinks in world units as zoom grows. */
export const handleAt = (r: Rect, p: Point, zoom: number): HandleId | null =>
  HANDLE_IDS.find((h) => {
    const c = handlePoint(r, h)
    return Math.abs(p.x - c.x) <= GRAB / zoom && Math.abs(p.y - c.y) <= GRAB / zoom
  }) ?? null

/** The box after dragging `h` to `to`: the opposite corner stays, the box never gets smaller than MIN_SIZE. */
export const resize = (r: Rect, h: HandleId, to: Point): Rect => {
  const fixed = handlePoint(r, ({ nw: "se", ne: "sw", sw: "ne", se: "nw" } as const)[h])
  const w = Math.max(MIN_SIZE, Math.abs(to.x - fixed.x))
  const ht = Math.max(MIN_SIZE, Math.abs(to.y - fixed.y))
  return { x: to.x < fixed.x ? fixed.x - w : fixed.x, y: to.y < fixed.y ? fixed.y - ht : fixed.y, w, h: ht }
}
