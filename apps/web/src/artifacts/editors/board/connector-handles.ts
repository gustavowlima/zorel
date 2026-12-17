// What a pointer can grab on the one selected item, pure: the "+" dots on the sides of a shape, and on a connector its two end
// handles and the pill on the middle of its movable segment. Hit areas are constant on screen (they shrink in world units as the
// zoom grows). The drawing is in draw.ts, the sessions that follow a grab are in connector-drag.ts.
import { type Board, type BoardElement, curveMid, isLocked, type Point, type Rect, type RouteResult, routeArrow, segmentHandles } from "@zorel/board-core"
import { PLUS_SIDES, type PlusSide, plusPoint } from "./handles"

/** A glue target while a connector end is dragged: the item's box and the side that would take the end. */
export interface Anchor { box: Rect; side: PlusSide }

export type EndName = "from" | "to"
export type Grab =
  | { kind: "plus"; id: string; side: PlusSide }
  | { kind: "end"; id: string; end: EndName }
  | { kind: "bend"; id: string }
  | { kind: "segment"; id: string; index: number; axis: "x" | "y" }

/** Radius of each hit area, in screen pixels (the dot is 20 px across, the end handle 10, the pill about 16 x 6). The pill's hit area is 24 px across: finger-sized while the pill stays small. */
export const HIT_PX = { plus: 10, end: 8, segment: 12 } as const
/** Items that show "+" dots. */
const PLUS_TYPES: ReadonlySet<BoardElement["type"]> = new Set(["note", "text", "rect", "ellipse", "diamond", "frame"])

/** The box the "+" dots go around: an editable, unlocked shape, note, text or frame; null for anything else. */
export const plusBoxOf = (el: BoardElement | undefined, canEdit: boolean, board: Pick<Board, "elements"> = { elements: el ? [el] : [] }): Rect | null =>
  canEdit && el && PLUS_TYPES.has(el.type) && !isLocked(el, board) ? { x: el.x, y: el.y, w: el.w, h: el.h } : null

/** A path handle: where it sits and the axis it slides along (across its segment); a curve's knob slides across its chord ("curve"). `index` is the segment of an elbow. */
export interface PathHandle { at: Point; axis: "x" | "y" | "curve"; index?: number }

/** Segments shorter than this on screen (pixels) get no pill: it would sit on the end handle or on the corner. */
export const MIN_SEGMENT_PX = 28

/** The path handles of a route: a pill on the middle of every long enough segment of an elbow (all stored as the connector's `via`), a knob at the midpoint of a curve (stored as `bend`). Straight lines have none. */
export const pathHandles = (r: RouteResult | null, zoom: number): PathHandle[] => {
  if (r?.kind === "curve") return [{ at: curveMid(r), axis: "curve" }]
  return r && r.radius > 0 ? segmentHandles(r.points, MIN_SEGMENT_PX / zoom) : []
}

const near = (a: Point, b: Point, radiusPx: number, zoom: number): boolean => Math.hypot(a.x - b.x, a.y - b.y) * zoom <= radiusPx

/** The end handle under `p`: the end wins over the start when they overlap. */
export const endHandleAt = (r: RouteResult | null, p: Point, zoom: number): EndName | null => {
  if (!r) return null
  const [start, end] = [r.points[0]!, r.points.at(-1)!]
  return near(p, end, HIT_PX.end, zoom) ? "to" : near(p, start, HIT_PX.end, zoom) ? "from" : null
}

const plusSideAt = (box: Rect, p: Point, zoom: number): PlusSide | null => PLUS_SIDES.find((s) => near(p, plusPoint(box, s, zoom), HIT_PX.plus, zoom)) ?? null

/** What `p` grabs on the single selected, editable element `el` (`shapes` is only read for a connector); null when nothing. */
export const grabOf = (el: BoardElement, shapes: ReadonlyMap<string, BoardElement>, p: Point, zoom: number, board: Pick<Board, "elements"> = { elements: [el] }): Grab | null => {
  if (isLocked(el, board)) return null
  if (el.type !== "arrow") {
    const box = plusBoxOf(el, true, board)
    const side = box && plusSideAt(box, p, zoom)
    return side ? { kind: "plus", id: el.id, side } : null
  }
  const r = routeArrow(el, shapes)
  const end = endHandleAt(r, p, zoom)
  if (end) return { kind: "end", id: el.id, end }
  const h = pathHandles(r, zoom).find((s) => near(p, s.at, HIT_PX.segment, zoom))
  if (!h) return null
  return h.axis === "curve" ? { kind: "bend", id: el.id } : { kind: "segment", id: el.id, index: h.index!, axis: h.axis }
}

/** The key of a grab in the cursor table. */
export const grabKey = (g: Grab): string => (g.kind === "bend" ? "bend-curve" : g.kind === "segment" ? `bend-${g.axis}` : g.kind)
