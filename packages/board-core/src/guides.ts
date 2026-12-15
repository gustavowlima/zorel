// Smart alignment guides (spec 044 section 6.5): pure maths, no DOM. The caller pre-filters `candidates` (the other
// elements near the moving box, from the spatial index) and passes the threshold in board units (6 screen px / zoom).
// Everything is deterministic: ties on distance go to the earlier candidate, then to the earlier anchor pair in the order
// [min, centre, max] of the moving box x [min, centre, max] of the candidate.
import type { Rect } from "./types.ts"

export type GuideKind = "edge" | "center" | "gap"
/**
 * A line in board coordinates. axis "x": a vertical line at x = `at` spanning y from..to; axis "y": a horizontal line at
 * y = `at` spanning x from..to. A "gap" guide is a horizontal (axis "y") or vertical (axis "x") segment across one equal gap.
 */
export interface Guide { axis: "x" | "y"; at: number; from: number; to: number; kind: GuideKind }
export interface Snap { dx: number; dy: number; guides: Guide[] }

/** Two coordinates count as aligned when they differ by less than this (float noise after a snap). */
const EPS = 1e-6
const NONE: Snap = { dx: 0, dy: 0, guides: [] }

type Anchor = { v: number; center: boolean }
const lo = (r: Rect, a: "x" | "y"): number => (a === "x" ? r.x : r.y)
const len = (r: Rect, a: "x" | "y"): number => (a === "x" ? r.w : r.h)
/** The three anchor lines of a box on an axis: start edge, centre, end edge (in this order). */
const anchors = (r: Rect, a: "x" | "y"): Anchor[] => [{ v: lo(r, a), center: false }, { v: lo(r, a) + len(r, a) / 2, center: true }, { v: lo(r, a) + len(r, a), center: false }]
const other = (a: "x" | "y"): "x" | "y" => (a === "x" ? "y" : "x")
const flip = (r: Rect): Rect => ({ x: r.y, y: r.x, w: r.h, h: r.w })
const mirror = (g: Guide): Guide => ({ ...g, axis: other(g.axis) })

/** The smallest adjustment (candidate anchor - moving anchor) within the threshold over all pairs; null when none. */
const nearest = (mine: readonly Anchor[], cands: readonly Rect[], axis: "x" | "y", threshold: number): number | null => {
  let best: number | null = null
  for (const c of cands) for (const m of mine) for (const t of anchors(c, axis)) {
    const d = t.v - m.v
    if (Math.abs(d) <= threshold && (best === null || Math.abs(d) < Math.abs(best) - EPS)) best = d
  }
  return best
}

/** The guide lines for the final box on one axis: one per aligned coordinate, spanning the box and every candidate on it. */
const lines = (box: Rect, cands: readonly Rect[], axis: "x" | "y", edges: readonly number[]): Guide[] => {
  const cross = other(axis)
  const out = new Map<string, Guide>()
  for (const c of cands) for (const m of anchors(box, axis)) {
    if (edges.length && !edges.some((e) => Math.abs(e - m.v) < EPS)) continue
    for (const t of anchors(c, axis)) {
      if (Math.abs(t.v - m.v) >= EPS) continue
      const kind: GuideKind = m.center || t.center ? "center" : "edge"
      const key = `${kind}:${t.v}`
      const from = Math.min(lo(box, cross), lo(c, cross)), to = Math.max(lo(box, cross) + len(box, cross), lo(c, cross) + len(c, cross))
      const g = out.get(key)
      out.set(key, g ? { ...g, from: Math.min(g.from, from), to: Math.max(g.to, to) } : { axis, at: t.v, from, to, kind })
    }
  }
  return [...out.values()].sort((a, b) => a.at - b.at)
}

/** Does `a` overlap `b` on the cross axis (so they sit in the same row or column)? */
const overlaps = (a: Rect, b: Rect, axis: "x" | "y"): boolean => { const c = other(axis); return lo(a, c) < lo(b, c) + len(b, c) && lo(b, c) < lo(a, c) + len(a, c) }

/**
 * Equal-spacing snap along one axis (phase 2). With the box between a left and a right neighbour it centres in their gap;
 * beside two neighbours it repeats their gap. Only neighbours in the same row/column count. Null when nothing is in reach.
 */
const gapSnap = (box: Rect, cands: readonly Rect[], axis: "x" | "y", threshold: number): { d: number; guides: Guide[] } | null => {
  const row = cands.filter((c) => overlaps(box, c, axis))
  const end = (r: Rect) => lo(r, axis) + len(r, axis)
  const before = row.filter((c) => end(c) <= lo(box, axis) + EPS).sort((a, b) => end(b) - end(a))
  const after = row.filter((c) => lo(c, axis) >= end(box) - EPS).sort((a, b) => lo(a, axis) - lo(b, axis))
  const nearestPast = (from: Rect, side: "before" | "after") => (side === "before" ? before.find((c) => end(c) <= lo(from, axis) + EPS && c !== from) : after.find((c) => lo(c, axis) >= end(from) - EPS && c !== from))
  // Each option: the target start of the box and the neighbours whose gaps it makes equal.
  const options: { start: number; chain: Rect[] }[] = []
  const [a, b] = [before[0], after[0]]
  if (a && b && lo(b, axis) - end(a) >= len(box, axis)) options.push({ start: end(a) + (lo(b, axis) - end(a) - len(box, axis)) / 2, chain: [a, b] })
  const a2 = a && nearestPast(a, "before")
  if (a && a2) options.push({ start: end(a) + (lo(a, axis) - end(a2)), chain: [a2, a] })
  const b2 = b && nearestPast(b, "after")
  if (b && b2) options.push({ start: lo(b, axis) - (lo(b2, axis) - end(b)) - len(box, axis), chain: [b, b2] })
  let best: { d: number; chain: Rect[] } | null = null
  for (const o of options) {
    const d = o.start - lo(box, axis)
    if (Math.abs(d) <= threshold && (!best || Math.abs(d) < Math.abs(best.d) - EPS)) best = { d, chain: o.chain }
  }
  if (!best) return null
  const snapped: Rect = axis === "x" ? { ...box, x: box.x + best.d } : { ...box, y: box.y + best.d }
  const parts = [...best.chain, snapped].sort((p, q) => lo(p, axis) - lo(q, axis))
  const cross = other(axis)
  const top = Math.max(...parts.map((r) => lo(r, cross))), bottom = Math.min(...parts.map((r) => lo(r, cross) + len(r, cross)))
  const at = top <= bottom ? (top + bottom) / 2 : lo(box, cross) + len(box, cross) / 2
  const guides: Guide[] = []
  for (let i = 1; i < parts.length; i++) guides.push({ axis: cross, at, from: end(parts[i - 1]!), to: lo(parts[i]!, axis), kind: "gap" })
  return { d: best.d, guides }
}

/**
 * Snap a moving box (the selection's bounding box) to the candidates. Per axis the closest edge/centre pair within
 * `threshold` wins (ties: earlier candidate, then anchor order). Where no edge or centre is in reach, an equal-spacing
 * snap is tried. `guides` describe the box after the snap.
 */
export const snapMove = (moving: Rect, candidates: readonly Rect[], threshold: number): Snap => {
  if (!candidates.length) return NONE
  const d: Record<"x" | "y", number> = { x: 0, y: 0 }
  const gaps: Guide[] = []
  for (const axis of ["x", "y"] as const) {
    const edge = nearest(anchors(moving, axis), candidates, axis, threshold)
    if (edge !== null) { d[axis] = edge; continue }
    const gap = axis === "x" ? gapSnap(moving, candidates, "x", threshold) : gapSnap(flip(moving), candidates.map(flip), "x", threshold)
    if (gap) { d[axis] = gap.d; gaps.push(...(axis === "x" ? gap.guides : gap.guides.map(mirror))) }
  }
  const box = { ...moving, x: moving.x + d.x, y: moving.y + d.y }
  const aligned = (axis: "x" | "y") => lines(box, candidates, axis, [])
  const guides = [...aligned("x"), ...aligned("y"), ...gaps]
  return guides.length ? { dx: d.x, dy: d.y, guides } : NONE
}

/** Which edges a resize handle moves: x "l"/"r", y "t"/"b". */
export const HANDLE_EDGES: Readonly<Record<string, { x?: "l" | "r"; y?: "t" | "b" }>> = {
  nw: { x: "l", y: "t" }, n: { y: "t" }, ne: { x: "r", y: "t" }, e: { x: "r" },
  se: { x: "r", y: "b" }, s: { y: "b" }, sw: { x: "l", y: "b" }, w: { x: "l" }
}

/**
 * Snap the edges a resize handle drags. `box` is the box as the pointer would leave it; the result is the adjustment of
 * the dragged edges (dx moves the left or right edge, dy the top or bottom), to be added to the pointer. Edges the
 * handle does not move never snap. Only edge/centre guides (no equal spacing on a resize).
 */
export const snapResize = (box: Rect, handle: string, candidates: readonly Rect[], threshold: number): Snap => {
  const moved = HANDLE_EDGES[handle]
  if (!moved || !candidates.length) return NONE
  const d: Record<"x" | "y", number> = { x: 0, y: 0 }
  const edges: Record<"x" | "y", number[]> = { x: [], y: [] }
  for (const axis of ["x", "y"] as const) {
    const side = moved[axis]
    if (!side) continue
    const edge = anchors(box, axis)[side === "l" || side === "t" ? 0 : 2]!
    const hit = nearest([edge], candidates, axis, threshold)
    if (hit === null) continue
    d[axis] = hit
    edges[axis] = [edge.v + hit]
  }
  const snapped: Rect = {
    x: moved.x === "l" ? box.x + d.x : box.x, y: moved.y === "t" ? box.y + d.y : box.y,
    w: box.w + (moved.x === "l" ? -d.x : moved.x === "r" ? d.x : 0), h: box.h + (moved.y === "t" ? -d.y : moved.y === "b" ? d.y : 0)
  }
  const guides = [...(edges.x.length ? lines(snapped, candidates, "x", edges.x) : []), ...(edges.y.length ? lines(snapped, candidates, "y", edges.y) : [])]
  return guides.length ? { dx: d.x, dy: d.y, guides } : NONE
}
