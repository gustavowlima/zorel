// Smart guides for a drag: finds the few elements near the moving box through the spatial index (never the whole board) and
// asks board-core's `snapMove` / `snapResize` what to snap to. The tools call this from their move/resize sessions; the
// controller only hands over the environment (`SnapEnv`, null while snapping is off: Alt/Option or Mod held).
import { boundsOf, byId, type Board, type Guide, type Point, type Rect, snapMove, snapResize, type SpatialIndex } from "@zorel/board-core"

/** Snap reach in screen pixels; the board threshold is this over the zoom. */
export const SNAP_PX = 6

export interface SnapEnv { board: Board; index: SpatialIndex; /** The visible board rectangle: nothing outside it is a target. */ view: Rect; zoom: number }
export interface Snapped { dx: number; dy: number; guides: Guide[] }
const NOTHING: Snapped = { dx: 0, dy: 0, guides: [] }

/**
 * The boxes a moving box may align to: elements in the strip around its columns and the strip around its rows, clipped to the
 * view (two thin queries instead of the whole viewport). Arrows are not targets; locked elements are; `exclude` (what moves) is not.
 */
export const targetsNear = (env: SnapEnv, box: Rect, exclude: ReadonlySet<string>, reach: number): Rect[] => {
  const { view } = env
  const ids = new Set([
    ...env.index.query({ x: box.x - reach, y: view.y, w: box.w + 2 * reach, h: view.h }),
    ...env.index.query({ x: view.x, y: box.y - reach, w: view.w, h: box.h + 2 * reach })
  ])
  const shapes = byId(env.board)
  const out: Rect[] = []
  for (const id of ids) {
    const el = shapes.get(id)
    if (!el || el.type === "arrow" || exclude.has(id) || (el.frameId && exclude.has(el.frameId))) continue
    const b = boundsOf(el, shapes)
    if (b && b.x < view.x + view.w && b.x + b.w > view.x && b.y < view.y + view.h && b.y + b.h > view.y) out.push(b)
  }
  return out
}

/** Moves `box` by (dx, dy) and snaps it; the result is the total offset to apply to the elements. */
export const snapMoved = (env: SnapEnv | null, box: Rect, d: Point, exclude: ReadonlySet<string>): Snapped => {
  if (!env) return { ...NOTHING, dx: d.x, dy: d.y }
  const reach = SNAP_PX / env.zoom
  const at = { ...box, x: box.x + d.x, y: box.y + d.y }
  const s = snapMove(at, targetsNear(env, at, exclude, reach), reach)
  return { dx: d.x + s.dx, dy: d.y + s.dy, guides: s.guides }
}

/** The handle that moves the edges the pointer really drags (the box may be flipped over its fixed edge); sides a handle does not touch stay out. */
export const draggedHandle = (box: Rect, grab: string, to: Point): string => {
  const x = grab.includes("w") ? (to.x < box.x + box.w ? "w" : "e") : grab.includes("e") ? (to.x < box.x ? "w" : "e") : ""
  const y = grab.includes("n") ? (to.y < box.y + box.h ? "n" : "s") : grab.includes("s") ? (to.y < box.y ? "n" : "s") : ""
  return y + x
}

/** The pointer for a resize, nudged so the dragged edges meet an aligned edge; `resized` is the box the pointer would leave. */
export const snapResized = (env: SnapEnv | null, resized: Rect, handle: string, to: Point, exclude: ReadonlySet<string>): { to: Point; guides: Guide[] } => {
  if (!env) return { to, guides: [] }
  const reach = SNAP_PX / env.zoom
  const s = snapResize(resized, handle, targetsNear(env, resized, exclude, reach), reach)
  return { to: { x: to.x + s.dx, y: to.y + s.dy }, guides: s.guides }
}
