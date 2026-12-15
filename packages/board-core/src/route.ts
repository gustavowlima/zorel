// Connector routing (spec 044 board addendum, section 4). Pure and O(1) per connector: a fixed small set of candidate
// polylines (Z, L, U, S and four-to-six channels around the glued boxes), each checked against the glued boxes and scored
// `length + 40 * bends`; the cheapest valid one wins, ties by fewer bends then candidate order, so the result is deterministic.
// ponytail: other shapes in the way are NOT avoided; upgrade path is a sparse orthogonal visibility grid + A* with a bend penalty,
// run only when the chosen candidate crosses a third shape (same signature, drop-in).
import { shapeKindOf } from "./defaults.ts"
import { type PathCmd, portOf } from "./shapes.ts"
import { throughVia, viaPoints } from "./segments.ts"
import type { ArrowEnd, BoardElement, Point, Rect, Vec } from "./types.ts"

type Dir = "top" | "right" | "bottom" | "left"
const NORMAL: Readonly<Record<Dir, Vec>> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } }

/** Tunables of the elbow router (world units). */
export const ROUTE = { stub: 20, minStub: 8, margin: 12, radius: 12, heavyRadius: 14, bendCost: 40, curveMin: 40, curveMax: 200, curveSteps: 12 } as const

export interface RouteResult {
  /** The polyline (poly) or its two ends (curve). */
  points: Point[]
  /** Corner radius for `roundedPath` (0 = sharp). */
  radius: number
  kind: "poly" | "curve"
  /** Curve only: the two cubic control points. */
  ctrl?: [Point, Point]
  /** The label anchor on the path. */
  labelAt: Point
  /** Unit vectors the heads point along (start: away from the line, end: into the target). */
  headDir: { start: Vec; end: Vec }
  /** True when the path follows the connector's stored `via` corners instead of the automatic route. */
  manual?: true
  /** Resolved glued sides (after `auto`), null for a free end; merging groups by these. */
  sides: { from: Dir | null; to: Dir | null }
}

export interface RouteOptions {
  /** Several connectors enter the same side: their last mid-segment sits on the shared stub. */
  mergeEnd?: boolean
  mergeStart?: boolean
}

interface End { pt: Point; n: Vec; box: Rect | null; side: Dir | null; glued: boolean }

const centerOf = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })
const sub = (a: Point, b: Point): Vec => ({ x: a.x - b.x, y: a.y - b.y })
const len = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)
const unit = (v: Vec): Vec => { const l = Math.hypot(v.x, v.y); return l === 0 ? { x: 1, y: 0 } : { x: v.x / l, y: v.y / l } }
const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y
const EPS = 1e-6

/** The side whose normal best faces `toward` (scaled by w/h so wide shapes prefer left/right). */
export const facing = (s: Rect, toward: Point): Dir => {
  const c = centerOf(s)
  return Math.abs(toward.x - c.x) * s.h >= Math.abs(toward.y - c.y) * s.w ? (toward.x >= c.x ? "right" : "left") : toward.y >= c.y ? "bottom" : "top"
}

const resolveEnd = (end: ArrowEnd | undefined, shapes: ReadonlyMap<string, BoardElement>, toward: Point): End | null => {
  if (!end) return null
  if (!("shape" in end)) return { pt: { x: end.x, y: end.y }, n: { x: 0, y: 0 }, box: null, side: null, glued: false }
  const s = shapes.get(end.shape)
  if (!s) return null
  const side: Dir = end.side === "auto" ? facing(s, toward) : end.side
  const local = portOf(shapeKindOf(s) ?? "rect", side, s.w, s.h)
  return { pt: { x: s.x + local.x, y: s.y + local.y }, n: NORMAL[side], box: { x: s.x, y: s.y, w: s.w, h: s.h }, side, glued: true }
}

const targetOf = (end: ArrowEnd | undefined, shapes: ReadonlyMap<string, BoardElement>): Point | null => {
  if (!end) return null
  if (!("shape" in end)) return end
  const s = shapes.get(end.shape)
  return s ? centerOf(s) : null
}

/** Both ends resolved to a port, an outward normal and a box (null = free); null when an end's shape is gone. */
export const resolveEnds = (arrow: BoardElement, shapes: ReadonlyMap<string, BoardElement>): [End, End] | null => {
  const [ta, tb] = [targetOf(arrow.from, shapes), targetOf(arrow.to, shapes)]
  if (!ta || !tb) return null
  const [p, q] = [resolveEnd(arrow.from, shapes, tb), resolveEnd(arrow.to, shapes, ta)]
  if (!p || !q) return null
  // A free end has no side: it leaves along the dominant axis towards the other end.
  const axisToward = (from: Point, to: Point): Vec => (Math.abs(to.x - from.x) >= Math.abs(to.y - from.y) ? { x: Math.sign(to.x - from.x) || 1, y: 0 } : { x: 0, y: Math.sign(to.y - from.y) })
  if (!p.glued) p.n = axisToward(p.pt, q.pt)
  if (!q.glued) q.n = axisToward(q.pt, p.pt)
  return [p, q]
}

// ---- geometry helpers ------------------------------------------------------------------------------------------------

const simplify = (pts: Point[]): Point[] => {
  const out: Point[] = []
  for (const p of pts) if (!out.length || len(out.at(-1)!, p) > EPS) out.push(p)
  const keep: Point[] = []
  for (const [i, p] of out.entries()) {
    const a = keep.at(-1), b = out[i + 1]
    if (a && b) {
      const [u, v] = [sub(p, a), sub(b, p)]
      if (Math.abs(u.x * v.y - u.y * v.x) < EPS && dot(u, v) > 0) continue
    }
    keep.push(p)
  }
  return keep
}

const lengthOf = (pts: Point[]): number => pts.slice(1).reduce((s, p, i) => s + len(pts[i]!, p), 0)

/** Does the segment pass through the open interior of `r` (shrunk by 0.5 so touching is fine)? Axis-aligned or not. */
const segCrosses = (a: Point, b: Point, r: Rect): boolean => {
  const [x0, y0, x1, y1] = [r.x + 0.5, r.y + 0.5, r.x + r.w - 0.5, r.y + r.h - 0.5]
  if (x1 <= x0 || y1 <= y0) return false
  let t0 = 0, t1 = 1
  const d = sub(b, a)
  for (const [p, q] of [[-d.x, a.x - x0], [d.x, x1 - a.x], [-d.y, a.y - y0], [d.y, y1 - a.y]] as const) {
    if (Math.abs(p) < EPS) { if (q <= 0) return false } else {
      const t = q / p
      if (p < 0) { if (t > t1) return false; t0 = Math.max(t0, t) } else { if (t < t0) return false; t1 = Math.min(t1, t) }
    }
  }
  return t1 - t0 > 1e-9
}

const inflate = (r: Rect, m: number): Rect => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m })
const gapBetween = (a: Rect, b: Rect): number => Math.hypot(Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w)), Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h)))

// ---- elbow ------------------------------------------------------------------------------------------------------------

type Axis = "x" | "y"
const at = (axis: Axis, prim: number, cross: number): Point => (axis === "x" ? { x: prim, y: cross } : { x: cross, y: prim })
const other = (a: Axis): Axis => (a === "x" ? "y" : "x")

interface Ctx { p: End; q: End; p1: Point; q1: Point; bend: number; mergeEnd: boolean; mergeStart: boolean; L: number; stub: number }

/** Candidate waypoint lists (each starts at p and ends at q), in preference order. */
const candidates = (c: Ctx): Point[][] => {
  const { p, q, p1, q1 } = c
  const out: Point[][] = []
  const ax: Axis = p.n.x !== 0 ? "x" : "y"
  const bx: Axis = q.n.x !== 0 ? "x" : "y"
  const boxes = [p.box, q.box].filter((b): b is Rect => b !== null)
  if (ax === bx) {
    const [sp, sq] = [p.n[ax], q.n[ax]]
    const cx = other(ax)
    if (sp === -sq && sp * (q1[ax] - p1[ax]) >= 0) {
      const m = c.mergeEnd ? q1[ax] : c.mergeStart ? p1[ax] : p1[ax] + (q1[ax] - p1[ax]) * c.bend
      out.push([p.pt, at(ax, m, p.pt[cx]), at(ax, m, q.pt[cx]), q.pt])
    }
    if (sp === sq) {
      const edges = boxes.map((b) => (ax === "x" ? (sp > 0 ? b.x + b.w : b.x) : sp > 0 ? b.y + b.h : b.y) + sp * ROUTE.margin)
      const cc = sp > 0 ? Math.max(p1[ax], q1[ax], ...edges) : Math.min(p1[ax], q1[ax], ...edges)
      out.push([p.pt, at(ax, cc, p.pt[cx]), at(ax, cc, q.pt[cx]), q.pt])
    }
  } else {
    // Perpendicular axes: the corner sits on p's axis line and q's axis line.
    out.push([p.pt, ax === "x" ? { x: q.pt.x, y: p.pt.y } : { x: p.pt.x, y: q.pt.y }, q.pt])
    out.push([p.pt, p1, ax === "x" ? { x: p1.x, y: q1.y } : { x: q1.x, y: p1.y }, q1, q.pt])
  }
  // Channels around the pair: above, below, left, right of the union, plus the middle of a gap between the boxes.
  const pts = boxes.length ? boxes : [{ x: Math.min(p.pt.x, q.pt.x), y: Math.min(p.pt.y, q.pt.y), w: Math.abs(p.pt.x - q.pt.x), h: Math.abs(p.pt.y - q.pt.y) }]
  const [x0, y0] = [Math.min(...pts.map((b) => b.x)), Math.min(...pts.map((b) => b.y))]
  const [x1, y1] = [Math.max(...pts.map((b) => b.x + b.w)), Math.max(...pts.map((b) => b.y + b.h))]
  const hs = [y0 - c.L, y1 + c.L], vs = [x0 - c.L, x1 + c.L]
  if (p.box && q.box) {
    const [a, b] = [p.box, q.box]
    if (a.y + a.h < b.y) hs.push((a.y + a.h + b.y) / 2)
    else if (b.y + b.h < a.y) hs.push((b.y + b.h + a.y) / 2)
    if (a.x + a.w < b.x) vs.push((a.x + a.w + b.x) / 2)
    else if (b.x + b.w < a.x) vs.push((b.x + b.w + a.x) / 2)
  }
  for (const y of hs) out.push([p.pt, p1, { x: p1.x, y }, { x: q1.x, y }, q1, q.pt])
  for (const x of vs) out.push([p.pt, p1, { x, y: p1.y }, { x, y: q1.y }, q1, q.pt])
  return out
}

const valid = (poly: Point[], c: Ctx, own: { p: Rect | null; q: Rect | null }): boolean => {
  if (poly.length < 2) return false
  const n = poly.length
  if (c.p.glued && dot(sub(poly[1]!, poly[0]!), c.p.n) <= EPS) return false
  if (c.q.glued && dot(sub(poly[n - 2]!, poly[n - 1]!), c.q.n) <= EPS) return false
  for (let i = 1; i < n - 1; i++) {
    const [u, v] = [sub(poly[i]!, poly[i - 1]!), sub(poly[i + 1]!, poly[i]!)]
    if (dot(u, v) < -EPS) return false // backtracking
  }
  const gap = own.p && own.q ? gapBetween(own.p, own.q) : Infinity
  // The margin shrinks in a tight gap so the stubs and the corridor between the boxes stay legal.
  const m = Math.min(ROUTE.margin, gap / 2, Math.max(0, gap - c.stub))
  const walls: Array<{ box: Rect; skip: number }> = []
  if (own.p) walls.push({ box: inflate(own.p, m), skip: 0 })
  if (own.q) walls.push({ box: inflate(own.q, m), skip: n - 2 })
  return walls.every(({ box, skip }) => poly.slice(1).every((b, i) => i === skip || !segCrosses(poly[i]!, b, box)))
}

/** The stub length at each end (0 for a free end). */
const stubsOf = (p: End, q: End, opt: RouteOptions): [number, number] => {
  const gap = p.box && q.box ? gapBetween(p.box, q.box) : len(p.pt, q.pt)
  const base = Math.max(ROUTE.minStub, Math.min(ROUTE.stub, gap / 2))
  return [p.glued ? base : 0, q.glued ? (opt.mergeEnd ? ROUTE.stub : base) : 0]
}

const elbow = (p: End, q: End, bend: number, opt: RouteOptions): Point[] => {
  const [Lp, Lq] = stubsOf(p, q, opt)
  const c: Ctx = {
    p, q, bend, mergeEnd: !!opt.mergeEnd, mergeStart: !!opt.mergeStart, L: ROUTE.stub, stub: Math.max(Lp, Lq),
    p1: { x: p.pt.x + p.n.x * Lp, y: p.pt.y + p.n.y * Lp }, q1: { x: q.pt.x + q.n.x * Lq, y: q.pt.y + q.n.y * Lq }
  }
  let best: { poly: Point[]; cost: number; bends: number } | null = null
  for (const raw of candidates(c)) {
    const poly = simplify(raw)
    const bends = Math.max(0, poly.length - 2)
    const cost = lengthOf(poly) + ROUTE.bendCost * bends + (valid(poly, c, { p: p.box, q: q.box }) ? 0 : 1e6)
    if (!best || cost < best.cost - EPS || (Math.abs(cost - best.cost) <= EPS && bends < best.bends)) best = { poly, cost, bends }
  }
  return best?.poly ?? [p.pt, q.pt]
}

// ---- curve ------------------------------------------------------------------------------------------------------------

const cubic = (a: Point, b: Point, c: Point, d: Point, t: number): Point => {
  const u = 1 - t
  return { x: u ** 3 * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t ** 3 * d.x, y: u ** 3 * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t ** 3 * d.y }
}

/** Both controls of the unbent curve (`bend` 0.5). */
const baseCtrl = (p: End, q: End): [Point, Point] => {
  const k = Math.min(ROUTE.curveMax, Math.max(ROUTE.curveMin, len(p.pt, q.pt) / 2))
  const pn = p.glued ? p.n : unit(sub(q.pt, p.pt)), qn = q.glued ? q.n : unit(sub(p.pt, q.pt))
  return [{ x: p.pt.x + pn.x * k, y: p.pt.y + pn.y * k }, { x: q.pt.x + qn.x * k, y: q.pt.y + qn.y * k }]
}

/** Unit normal of the chord p -> q (its left side); `bend` above 0.5 pushes the curve this way. */
const chordNormal = (p: Point, q: Point): Vec => unit({ x: -(q.y - p.y), y: q.x - p.x })

/**
 * The cubic's controls. `bend` (0..1, 0.5 = none) slides both controls across the chord by `(bend - 0.5) * 2 * chord length`,
 * so the stored value is scale-free and a stored default curve is unchanged.
 */
const curveCtrl = (p: End, q: End, bend: number): [Point, Point] => {
  const [a, b] = baseCtrl(p, q)
  const n = chordNormal(p.pt, q.pt), v = (bend - 0.5) * 2 * len(p.pt, q.pt)
  return [{ x: a.x + n.x * v, y: a.y + n.y * v }, { x: b.x + n.x * v, y: b.y + n.y * v }]
}

/** The cubic's midpoint: where a curved connector's handle sits and what a drag moves. */
export const curveMid = (r: RouteResult): Point => {
  const [a, d] = [r.points[0]!, r.points[1]!], [b, c] = r.ctrl!
  return cubic(a, b, c, d, 0.5)
}

/** The curve flattened to `curveSteps` segments (hit tests, bounds, label). */
export const flattenCurve = (r: RouteResult): Point[] => {
  const [a, d] = [r.points[0]!, r.points[1]!]
  const [b, c] = r.ctrl!
  return Array.from({ length: ROUTE.curveSteps + 1 }, (_, i) => cubic(a, b, c, d, i / ROUTE.curveSteps))
}

/** The polyline to hit-test or measure: the route itself, or the flattened curve. */
export const polylineOf = (r: RouteResult): Point[] => (r.kind === "curve" ? flattenCurve(r) : r.points)

/** The middle of the longest segment: where a label sits until it is moved (the first one wins a tie). */
export const longestMid = (pts: ReadonlyArray<Point>): Point => {
  let best = 0
  for (let i = 1; i < pts.length - 1; i++) if (len(pts[i]!, pts[i + 1]!) > len(pts[best]!, pts[best + 1]!) + EPS) best = i
  const [a, b] = [pts[best]!, pts[best + 1] ?? pts[best]!]
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

/** The elbow through the stored corners: the ends keep their anchors and a glued end still leaves along its side. */
const manualElbow = (p: End, q: End, via: ReadonlyArray<number>): Point[] => {
  const axis = (e: End): "x" | "y" | undefined => (e.glued ? (e.n.x !== 0 ? "x" : "y") : undefined)
  return throughVia(p.pt, viaPoints(via), q.pt, axis(p), axis(q))
}

/** The point at fraction `t` of the path's length. */
export const pointAt = (pts: ReadonlyArray<Point>, t: number): Point => {
  const total = lengthOf(pts as Point[])
  let left = Math.max(0, Math.min(1, t)) * total
  for (let i = 1; i < pts.length; i++) {
    const l = len(pts[i - 1]!, pts[i]!)
    if (left <= l || i === pts.length - 1) {
      const f = l === 0 ? 0 : Math.min(1, left / l)
      return { x: pts[i - 1]!.x + (pts[i]!.x - pts[i - 1]!.x) * f, y: pts[i - 1]!.y + (pts[i]!.y - pts[i - 1]!.y) * f }
    }
    left -= l
  }
  return pts[0]!
}

/** `bend` (clamped to BEND_RANGE) that puts an elbow's middle segment through `to`, measured between the two stubs along the first segment's axis; null when the ends have no such axis. */
export const BEND_RANGE = { min: 0.1, max: 0.9 } as const
export const elbowBend = (arrow: BoardElement, shapes: ReadonlyMap<string, BoardElement>, to: Point): number | null => {
  const ends = resolveEnds(arrow, shapes)
  if (!ends) return null
  const [p, q] = ends
  const [Lp, Lq] = stubsOf(p, q, {})
  const ax: Axis = p.n.x !== 0 ? "x" : "y"
  const [a, b] = [p.pt[ax] + p.n[ax] * Lp, q.pt[ax] + q.n[ax] * Lq]
  if (Math.abs(b - a) < EPS) return null
  return Math.min(BEND_RANGE.max, Math.max(BEND_RANGE.min, (to[ax] - a) / (b - a)))
}

/** `bend` (clamped to BEND_RANGE) that puts a curved connector's midpoint on `to`; null when its ends coincide. */
export const curveBend = (arrow: BoardElement, shapes: ReadonlyMap<string, BoardElement>, to: Point): number | null => {
  const ends = resolveEnds(arrow, shapes)
  if (!ends) return null
  const [p, q] = ends
  const chord = len(p.pt, q.pt)
  if (chord < EPS) return null
  const [a, b] = baseCtrl(p, q), n = chordNormal(p.pt, q.pt)
  const mid = cubic(p.pt, a, b, q.pt, 0.5)
  // Shifting both controls by v moves the midpoint by 3/4 v.
  const v = ((to.x - mid.x) * n.x + (to.y - mid.y) * n.y) / 0.75
  return Math.min(BEND_RANGE.max, Math.max(BEND_RANGE.min, 0.5 + v / (2 * chord)))
}

/** Where the arrow runs; null when an end is glued to a shape that no longer exists. */
export const routeArrow = (arrow: BoardElement, shapes: ReadonlyMap<string, BoardElement>, opt: RouteOptions = {}): RouteResult | null => {
  const ends = resolveEnds(arrow, shapes)
  if (!ends) return null
  const [p, q] = ends
  const kind = arrow.route ?? "straight"
  const sides = { from: p.side, to: q.side }
  const t = arrow.labelAt ?? 0.5
  if (kind === "curved") {
    const ctrl = curveCtrl(p, q, arrow.bend ?? 0.5)
    const r: RouteResult = { points: [p.pt, q.pt], radius: 0, kind: "curve", ctrl, labelAt: p.pt, headDir: { start: unit(sub(p.pt, ctrl[0])), end: unit(sub(q.pt, ctrl[1])) }, sides }
    r.labelAt = pointAt(flattenCurve(r), t)
    return r
  }
  const manual = kind === "elbow" && !!arrow.via && arrow.via.length >= 2
  const points = manual ? manualElbow(p, q, arrow.via!) : kind === "elbow" ? elbow(p, q, arrow.bend ?? 0.5, opt) : [p.pt, q.pt]
  const n = points.length
  const heavy = arrow.style.strokeWidth === "heavy"
  return {
    points, radius: kind === "elbow" ? (heavy ? ROUTE.heavyRadius : ROUTE.radius) : 0, kind: "poly", ...(manual ? { manual: true as const } : {}),
    labelAt: arrow.labelAt === undefined && kind === "elbow" ? longestMid(points) : pointAt(points, t),
    headDir: { start: unit(sub(points[0]!, points[1] ?? points[0]!)), end: unit(sub(points[n - 1]!, points[n - 2] ?? points[n - 1]!)) }, sides
  }
}

/** The polyline with rounded corners as path commands (canvas and SVG share them). Each corner radius is clamped to half the shorter neighbour. */
export const roundedPath = (points: ReadonlyArray<Point>, r: number): PathCmd[] => {
  if (!points.length) return []
  const out: PathCmd[] = [["M", points[0]!.x, points[0]!.y]]
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1]!, points[i]!, points[i + 1]!]
    const k = Math.min(r, len(a, b) / 2, len(b, c) / 2)
    if (k <= EPS) { out.push(["L", b.x, b.y]); continue }
    const [u, v] = [unit(sub(a, b)), unit(sub(c, b))]
    out.push(["L", b.x + u.x * k, b.y + u.y * k], ["Q", b.x, b.y, b.x + v.x * k, b.y + v.y * k])
  }
  const last = points.at(-1)!
  if (points.length > 1) out.push(["L", last.x, last.y])
  return out
}

/** The connector's whole outline as path commands: rounded polyline, or the cubic. */
export const routePath = (r: RouteResult): PathCmd[] =>
  r.kind === "curve" ? [["M", r.points[0]!.x, r.points[0]!.y], ["C", r.ctrl![0].x, r.ctrl![0].y, r.ctrl![1].x, r.ctrl![1].y, r.points[1]!.x, r.points[1]!.y]] : roundedPath(r.points, r.radius)

/** Cache keyed by arrow id and a hash of its inputs: a drag recomputes only the arrows whose shapes moved. */
export const createRouteCache = () => {
  const cache = new Map<string, { key: string; value: RouteResult | null }>()
  const keyOf = (arrow: BoardElement, shapes: ReadonlyMap<string, BoardElement>, opt: RouteOptions): string => {
    const box = (e: ArrowEnd | undefined): string => {
      if (!e) return "-"
      if (!("shape" in e)) return `${e.x},${e.y}`
      const s = shapes.get(e.shape)
      return s ? `${e.side}:${s.x},${s.y},${s.w},${s.h},${s.shape ?? s.type}` : "gone"
    }
    return [box(arrow.from), box(arrow.to), arrow.route ?? "", arrow.bend ?? "", arrow.labelAt ?? "", arrow.via?.join(",") ?? "", arrow.style.strokeWidth ?? "", opt.mergeEnd ? 1 : 0, opt.mergeStart ? 1 : 0].join("|")
  }
  return {
    get(arrow: BoardElement, shapes: ReadonlyMap<string, BoardElement>, opt: RouteOptions = {}): RouteResult | null {
      const key = keyOf(arrow, shapes, opt)
      const hit = cache.get(arrow.id)
      if (hit && hit.key === key) return hit.value
      const value = routeArrow(arrow, shapes, opt)
      cache.set(arrow.id, { key, value })
      return value
    },
    drop(id: string): void { cache.delete(id) },
    clear(): void { cache.clear() }
  }
}
