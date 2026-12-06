import type { Board, BoardElement, Point, Rect, Side } from "./types.ts"

export const GAP = 24

export const SIZES: Readonly<Record<string, { w: number; h: number }>> = {
  note: { w: 160, h: 120 },
  text: { w: 200, h: 40 },
  rect: { w: 160, h: 100 },
  ellipse: { w: 160, h: 100 },
  diamond: { w: 160, h: 100 },
  frame: { w: 480, h: 360 },
  image: { w: 240, h: 180 }
}

export const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
export const contains = (outer: Rect, inner: Rect): boolean =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h
export const center = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })

export const union = (rects: ReadonlyArray<Rect>): Rect | null => {
  if (rects.length === 0) return null
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const r of rects) {
    x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h)
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

export const byId = (board: Board): Map<string, BoardElement> => new Map(board.elements.map((e) => [e.id, e]))

/** Where an arrow end lands: the middle of a side of its shape, or the free point. `toward` resolves side "auto". */
export const anchor = (end: BoardElement["from"], shapes: ReadonlyMap<string, BoardElement>, toward: Point): Point | null => {
  if (!end) return null
  if (!("shape" in end)) return end
  const s = shapes.get(end.shape)
  if (!s) return null
  const c = center(s)
  const side: Exclude<Side, "auto"> =
    end.side !== "auto" ? end.side
    : Math.abs(toward.x - c.x) * s.h >= Math.abs(toward.y - c.y) * s.w ? (toward.x >= c.x ? "right" : "left")
    : toward.y >= c.y ? "bottom" : "top"
  const at: Record<Exclude<Side, "auto">, Point> = {
    top: { x: c.x, y: s.y }, bottom: { x: c.x, y: s.y + s.h }, left: { x: s.x, y: c.y }, right: { x: s.x + s.w, y: c.y }
  }
  return at[side]
}

const endCenter = (end: BoardElement["from"], shapes: ReadonlyMap<string, BoardElement>): Point | null => {
  if (!end) return null
  if (!("shape" in end)) return end
  const s = shapes.get(end.shape)
  return s ? center(s) : null
}

/** The polyline of an arrow. ponytail: straight segment, no elbow routing; add orthogonal routing when needed. */
export const route = (arrow: BoardElement, shapes: ReadonlyMap<string, BoardElement>): Point[] | null => {
  const a = endCenter(arrow.from, shapes), b = endCenter(arrow.to, shapes)
  if (!a || !b) return null
  const p = anchor(arrow.from, shapes, b), q = anchor(arrow.to, shapes, a)
  return p && q ? [p, q] : null
}

/** The box of an element; arrows and freehand derive it. Null for an arrow whose ends no longer exist. */
export const boundsOf = (el: BoardElement, shapes: ReadonlyMap<string, BoardElement>): Rect | null => {
  if (el.type !== "arrow") return { x: el.x, y: el.y, w: el.w, h: el.h }
  const pts = route(el, shapes)
  return pts ? union(pts.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 }))) : null
}

export const distToSegment = (p: Point, a: Point, b: Point): number => {
  const dx = b.x - a.x, dy = b.y - a.y
  const len = dx * dx + dy * dy
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}
