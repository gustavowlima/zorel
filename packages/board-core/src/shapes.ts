// The shape table (spec 044 board addendum 3.3): one geometry per kind, shared by the canvas (`Path2D` from the commands) and the
// SVG export (`d=""`), so preview/export parity is structural. Pure; coordinates are local (0..w, 0..h).
import type { Point, ShapeKind, Side } from "./types.ts"

export type PathCmd =
  | readonly ["M", number, number]
  | readonly ["L", number, number]
  | readonly ["Q", number, number, number, number]
  | readonly ["C", number, number, number, number, number, number]
  | readonly ["A", number, number, number, number, number, number, number]
  | readonly ["Z"]

type Dir = Exclude<Side, "auto">
export interface Inset { l: number; t: number; r: number; b: number }
export interface ShapeDef {
  /** The outline in local coordinates; `r` is the corner radius (only `rect` uses it). */
  path(w: number, h: number, r: number): PathCmd[]
  /** The text box as fractions of w/h. */
  inset: Inset
  /** Where connectors glue, normalised (default: the middle of each side of the box). */
  ports?: Partial<Record<Dir, Point>>
  /** Point test in local coordinates; the spatial index gives the box, this refines. */
  contains(x: number, y: number, w: number, h: number): boolean
}

const K = 0.5522847498 // cubic circle constant
const poly = (pts: ReadonlyArray<readonly [number, number]>): PathCmd[] => [
  ["M", pts[0]![0], pts[0]![1]], ...pts.slice(1).map((p): PathCmd => ["L", p[0], p[1]]), ["Z"]
]

const roundRect = (w: number, h: number, r: number): PathCmd[] => {
  const k = Math.max(0, Math.min(r, w / 2, h / 2))
  if (k === 0) return poly([[0, 0], [w, 0], [w, h], [0, h]])
  const c = k * (1 - K)
  return [
    ["M", k, 0], ["L", w - k, 0], ["C", w - c, 0, w, c, w, k], ["L", w, h - k], ["C", w, h - c, w - c, h, w - k, h],
    ["L", k, h], ["C", c, h, 0, h - c, 0, h - k], ["L", 0, k], ["C", 0, c, c, 0, k, 0], ["Z"]
  ]
}

const ellipse = (w: number, h: number): PathCmd[] => {
  const [rx, ry, cx, cy] = [w / 2, h / 2, w / 2, h / 2]
  return [
    ["M", cx + rx, cy], ["C", cx + rx, cy + K * ry, cx + K * rx, cy + ry, cx, cy + ry], ["C", cx - K * rx, cy + ry, cx - rx, cy + K * ry, cx - rx, cy],
    ["C", cx - rx, cy - K * ry, cx - K * rx, cy - ry, cx, cy - ry], ["C", cx + K * rx, cy - ry, cx + rx, cy - K * ry, cx + rx, cy], ["Z"]
  ]
}

const cylinder = (w: number, h: number): PathCmd[] => {
  const ry = Math.min(h * 0.15, w / 4)
  const bow = (4 / 3) * ry
  return [
    ["M", 0, ry], ["C", 0, ry - bow, w, ry - bow, w, ry], ["L", w, h - ry], ["C", w, h - ry + bow, 0, h - ry + bow, 0, h - ry], ["Z"],
    ["M", 0, ry], ["C", 0, ry + bow, w, ry + bow, w, ry]
  ]
}

const document = (w: number, h: number): PathCmd[] => [
  ["M", 0, 0], ["L", w, 0], ["L", w, h * 0.85], ["Q", w * 0.75, h * 0.7, w * 0.5, h * 0.85], ["Q", w * 0.25, h, 0, h * 0.85], ["Z"]
]

const speech = (w: number, h: number, r: number): PathCmd[] => {
  const b = h * 0.8
  const k = Math.max(0, Math.min(r, w / 2, b / 2))
  return [
    ["M", k, 0], ["L", w - k, 0], ["Q", w, 0, w, k], ["L", w, b - k], ["Q", w, b, w - k, b], ["L", w * 0.36, b], ["L", w * 0.2, h], ["L", w * 0.24, b],
    ["L", k, b], ["Q", 0, b, 0, b - k], ["L", 0, k], ["Q", 0, 0, k, 0], ["Z"]
  ]
}

/** Flattens a path to polylines (curves in 8 steps); used by the point tests and by anything that needs vertices. */
export const flattenPath = (cmds: ReadonlyArray<PathCmd>): Point[][] => {
  const out: Point[][] = []
  let cur: Point[] = []
  let at: Point = { x: 0, y: 0 }
  const lerp = (f: (t: number) => Point) => { for (let i = 1; i <= 8; i++) cur.push(f(i / 8)) }
  for (const c of cmds) {
    if (c[0] === "M") { if (cur.length) out.push(cur); at = { x: c[1], y: c[2] }; cur = [at] }
    else if (c[0] === "L") { at = { x: c[1], y: c[2] }; cur.push(at) }
    else if (c[0] === "Q") {
      const a = at
      lerp((t) => ({ x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c[1] + t * t * c[3], y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c[2] + t * t * c[4] }))
      at = { x: c[3], y: c[4] }
    } else if (c[0] === "C") {
      const a = at
      lerp((t) => {
        const u = 1 - t
        return { x: u ** 3 * a.x + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t ** 3 * c[5], y: u ** 3 * a.y + 3 * u * u * t * c[2] + 3 * u * t * t * c[4] + t ** 3 * c[6] }
      })
      at = { x: c[5], y: c[6] }
    } else if (c[0] === "A") { at = { x: c[6], y: c[7] }; cur.push(at) }
  }
  if (cur.length) out.push(cur)
  return out
}

const inside = (ring: Point[], x: number, y: number): boolean => {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit
  }
  return hit
}

const byPath = (path: (w: number, h: number, r: number) => PathCmd[]) => (x: number, y: number, w: number, h: number): boolean =>
  flattenPath(path(w, h, 8)).some((ring) => ring.length > 2 && inside(ring, x, y))
const box = (x: number, y: number, w: number, h: number): boolean => x >= 0 && y >= 0 && x <= w && y <= h

const def = (path: ShapeDef["path"], inset: Inset, extra: Partial<Pick<ShapeDef, "ports" | "contains">> = {}): ShapeDef =>
  ({ path, inset, contains: extra.contains ?? byPath(path), ...(extra.ports ? { ports: extra.ports } : {}) })
const full: Inset = { l: 0, t: 0, r: 0, b: 0 }
const sym = (x: number, y: number): Inset => ({ l: x, t: y, r: x, b: y })

export const SHAPES: Readonly<Record<ShapeKind, ShapeDef>> = {
  rect: def((w, h, r) => roundRect(w, h, r), full, { contains: box }),
  square: def((w, h) => roundRect(w, h, 0), full, { contains: box }),
  // Insets reproduce today's text boxes (ellipse 78 % wide, diamond 60 %).
  ellipse: def((w, h) => ellipse(w, h), sym(0.11, 0.11), { contains: (x, y, w, h) => ((x - w / 2) / (w / 2)) ** 2 + ((y - h / 2) / (h / 2)) ** 2 <= 1 }),
  diamond: def((w, h) => poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]), sym(0.2, 0.2), { contains: (x, y, w, h) => Math.abs(x - w / 2) / (w / 2) + Math.abs(y - h / 2) / (h / 2) <= 1 }),
  triangle: def((w, h) => poly([[w / 2, 0], [w, h], [0, h]]), { l: 0.25, t: 0.4, r: 0.25, b: 0.05 }, {
    ports: { top: { x: 0.5, y: 0 }, right: { x: 0.75, y: 0.5 }, bottom: { x: 0.5, y: 1 }, left: { x: 0.25, y: 0.5 } }
  }),
  "triangle-down": def((w, h) => poly([[0, 0], [w, 0], [w / 2, h]]), { l: 0.25, t: 0.05, r: 0.25, b: 0.4 }, {
    ports: { top: { x: 0.5, y: 0 }, right: { x: 0.75, y: 0.5 }, bottom: { x: 0.5, y: 1 }, left: { x: 0.25, y: 0.5 } }
  }),
  hexagon: def((w, h) => poly([[w * 0.25, 0], [w * 0.75, 0], [w, h / 2], [w * 0.75, h], [w * 0.25, h], [0, h / 2]]), sym(0.15, 0.05)),
  pentagon: def((w, h) => poly([[w / 2, 0], [w, h * 0.38], [w * 0.81, h], [w * 0.19, h], [0, h * 0.38]]), { l: 0.15, t: 0.25, r: 0.15, b: 0.05 }),
  parallelogram: def((w, h) => poly([[w * 0.2, 0], [w, 0], [w * 0.8, h], [0, h]]), sym(0.15, 0), {
    ports: { top: { x: 0.6, y: 0 }, right: { x: 0.9, y: 0.5 }, bottom: { x: 0.4, y: 1 }, left: { x: 0.1, y: 0.5 } }
  }),
  cylinder: def((w, h) => cylinder(w, h), { l: 0.05, t: 0.25, r: 0.05, b: 0.1 }),
  document: def((w, h) => document(w, h), { l: 0.05, t: 0.05, r: 0.05, b: 0.2 }),
  chevron: def((w, h) => poly([[0, 0], [w * 0.75, 0], [w, h / 2], [w * 0.75, h], [0, h], [w * 0.25, h / 2]]), { l: 0.25, t: 0.05, r: 0.2, b: 0.05 }),
  speech: def((w, h, r) => speech(w, h, r), { l: 0.05, t: 0.05, r: 0.05, b: 0.25 })
}

/** The commands as an SVG path `d`, numbers rounded so the output is deterministic. */
export const pathToSvg = (cmds: ReadonlyArray<PathCmd>, dx = 0, dy = 0): string => {
  const n = (v: number): string => String(Math.round(v * 100) / 100 + 0)
  return cmds.map((c) => {
    if (c[0] === "Z") return "Z"
    if (c[0] === "A") return `A${n(c[1])} ${n(c[2])} ${n(c[3])} ${n(c[4])} ${n(c[5])} ${n(c[6] + dx)} ${n(c[7] + dy)}`
    const rest = c.slice(1) as number[]
    return c[0] + rest.map((v, i) => n(v + (i % 2 === 0 ? dx : dy))).join(" ")
  }).join("")
}

/** The port of a side in local coordinates (the shape's own port, else the middle of the box side). */
export const portOf = (kind: ShapeKind, side: Dir, w: number, h: number): Point => {
  const p = SHAPES[kind].ports?.[side]
  if (p) return { x: p.x * w, y: p.y * h }
  return side === "top" ? { x: w / 2, y: 0 } : side === "bottom" ? { x: w / 2, y: h } : side === "left" ? { x: 0, y: h / 2 } : { x: w, y: h / 2 }
}
