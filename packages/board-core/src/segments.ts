// Manual elbow routes (spec 044 Appendix A, board addendum): pure geometry on an orthogonal polyline. A connector with a stored
// `via` list (the interior vertices of its path) follows it instead of the automatic router; dragging a segment's pill moves that
// segment across its own direction and re-derives the list. No DOM, no Yjs; deterministic, so the same drag stores the same bytes.
import type { Point } from "./types"

const EPS = 1e-6
/** Longest corner list a stored route may hold (a sanity cap for the file and for agents' reads). */
export const MAX_VIA = 16
/** How far from an anchor the jog of a moved end segment sits (world units; shorter segments jog at their middle). */
export const JOG = 20
/** Stored coordinates are rounded to this many decimals, so float noise never makes a diff. */
const DECIMALS = 100

const len = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)
const round = (n: number): number => Math.round(n * DECIMALS) / DECIMALS
const horizontal = (a: Point, b: Point): boolean => Math.abs(a.y - b.y) < EPS
const vertical = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) < EPS

/** The polyline without zero-length segments and without middle points on a straight run (a spike that doubles back is cut too). */
export const tidy = (pts: ReadonlyArray<Point>): Point[] => {
  let out = pts.filter((p, i) => i === 0 || len(pts[i - 1]!, p) > EPS)
  for (let changed = true; changed;) {
    changed = false
    const next: Point[] = []
    for (const [i, p] of out.entries()) {
      const a = next.at(-1), b = out[i + 1]
      if (a && b && Math.abs((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)) < EPS) { changed = true; continue }
      next.push(p)
    }
    out = next
  }
  return out
}

/** A pill on a segment: where it sits (the middle) and the axis the segment slides along (a vertical segment slides along x). */
export interface SegmentHandle { index: number; at: Point; axis: "x" | "y" }

/** One handle per axis-aligned segment at least `minLen` long (world units: callers pass a constant screen size over the zoom). */
export const segmentHandles = (pts: ReadonlyArray<Point>, minLen = 0): SegmentHandle[] =>
  pts.slice(1).flatMap((b, i) => {
    const a = pts[i]!
    const axis = horizontal(a, b) ? "y" : vertical(a, b) ? "x" : null
    return axis && len(a, b) >= Math.max(minLen, EPS) ? [{ index: i, at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, axis }] : []
  })

/**
 * The path with segment `index` moved by `delta` across its direction (up/down for a horizontal one, left/right for a vertical
 * one). The neighbours stretch or shrink and stay orthogonal; a segment that touches an end keeps that end where it is and gets a
 * jog (a new bend) near it, so a glued end still leaves along its side. The result is tidy.
 */
export const moveSegment = (pts: ReadonlyArray<Point>, index: number, delta: number): Point[] => {
  const [a, b] = [pts[index], pts[index + 1]]
  if (!a || !b || Math.abs(delta) < EPS) return [...pts]
  const flat = horizontal(a, b)
  if (!flat && !vertical(a, b)) return [...pts]
  const shift = (p: Point): Point => (flat ? { x: p.x, y: p.y + delta } : { x: p.x + delta, y: p.y })
  const k = Math.min(JOG, len(a, b) / 2)
  const u = { x: (b.x - a.x) / len(a, b), y: (b.y - a.y) / len(a, b) }
  const jogA: Point = { x: a.x + u.x * k, y: a.y + u.y * k }, jogB: Point = { x: b.x - u.x * k, y: b.y - u.y * k }
  const first = index === 0, last = index + 2 === pts.length
  return tidy([...pts.slice(0, index), ...(first ? [a, jogA, shift(jogA)] : [shift(a)]), ...(last ? [shift(jogB), jogB, b] : [shift(b)]), ...pts.slice(index + 2)])
}

/** The interior vertices of a path as the flat, rounded `via` list; empty when the path has none (it is a straight line: nothing to store). */
export const viaOf = (pts: ReadonlyArray<Point>): number[] => pts.slice(1, -1).flatMap((p) => [round(p.x), round(p.y)])

/** The via list moved by a step. */
export const shiftVia = (via: ReadonlyArray<number>, dx: number, dy: number): number[] => via.map((v, i) => round(v + (i % 2 ? dy : dx)))

/** The via list as points. */
export const viaPoints = (via: ReadonlyArray<number>): Point[] => Array.from({ length: via.length >> 1 }, (_, i) => ({ x: via[2 * i]!, y: via[2 * i + 1]! }))

/**
 * The orthogonal path through `a`, the stored corners and `b`. A pair of points that is not axis-aligned (a shape moved since the
 * route was stored) gets one corner: the first leaves along `startAxis` when given, the last arrives along `endAxis`, the others
 * turn against the segment before them.
 */
export const throughVia = (a: Point, via: ReadonlyArray<Point>, b: Point, startAxis?: "x" | "y", endAxis?: "x" | "y"): Point[] => {
  const pts = [a, ...via, b]
  const out: Point[] = [a]
  let turn: boolean | null = null // whether the segment just before is horizontal
  for (let i = 1; i < pts.length; i++) {
    const [p, q] = [pts[i - 1]!, pts[i]!]
    if (!horizontal(p, q) && !vertical(p, q)) {
      // The first leg of the corner runs horizontally when `wantHorizontal`.
      const wantHorizontal =
        i === 1 && startAxis ? startAxis === "x" : i === pts.length - 1 && endAxis ? endAxis !== "x" : turn !== null ? !turn : Math.abs(q.x - p.x) >= Math.abs(q.y - p.y)
      out.push(wantHorizontal ? { x: q.x, y: p.y } : { x: p.x, y: q.y })
    }
    const last = out.at(-1)!
    if (len(last, q) > EPS) turn = horizontal(last, q)
    out.push(q)
  }
  return tidy(out)
}
