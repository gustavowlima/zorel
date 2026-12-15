// Arrow heads as data (spec 7.1): points in a unit space where the tip is at (0,0) and the line comes from -x. The canvas and
// the SVG both turn the same geometry into path commands, so a head cannot differ between preview and export.
import type { Head, Point } from "./types.ts"
import type { PathCmd } from "./shapes.ts"

type Geometry = { kind: "poly"; pts: ReadonlyArray<readonly [number, number]>; closed: boolean; fill: "solid" | "hollow" | "none" } | { kind: "circle"; cx: number; r: number }

export const HEAD_GEOMETRY: Readonly<Record<Exclude<Head, "none">, Geometry>> = {
  arrow: { kind: "poly", pts: [[0, 0], [-1, -0.5], [-1, 0.5]], closed: true, fill: "solid" },
  open: { kind: "poly", pts: [[-1, -0.5], [0, 0], [-1, 0.5]], closed: false, fill: "none" },
  triangle: { kind: "poly", pts: [[0, 0], [-1, -0.5], [-1, 0.5]], closed: true, fill: "hollow" },
  diamond: { kind: "poly", pts: [[0, 0], [-0.5, -0.4], [-1, 0], [-0.5, 0.4]], closed: true, fill: "solid" },
  bar: { kind: "poly", pts: [[0, -0.5], [0, 0.5]], closed: false, fill: "none" },
  dot: { kind: "circle", cx: -0.5, r: 0.5 }
}

const K = 0.5522847498
export interface HeadShape { path: PathCmd[]; fill: "solid" | "hollow" | "none" }

/** The head at `tip`, pointing along the unit vector `dir`, `size` world units long. Null for `none`. */
export const headShape = (head: Head, tip: Point, dir: Point, size: number): HeadShape | null => {
  if (head === "none") return null
  const g = HEAD_GEOMETRY[head]
  const at = (u: number, v: number): [number, number] => [tip.x + (u * dir.x - v * dir.y) * size, tip.y + (u * dir.y + v * dir.x) * size]
  if (g.kind === "circle") {
    const [c, r] = [g.cx, g.r]
    const q = (u: number, v: number) => at(c + u * r, v * r)
    return {
      fill: "solid",
      path: [["M", ...q(1, 0)], ["C", ...q(1, K), ...q(K, 1), ...q(0, 1)], ["C", ...q(-K, 1), ...q(-1, K), ...q(-1, 0)], ["C", ...q(-1, -K), ...q(-K, -1), ...q(0, -1)], ["C", ...q(K, -1), ...q(1, -K), ...q(1, 0)], ["Z"]]
    }
  }
  const pts = g.pts.map(([u, v]) => at(u, v))
  const path: PathCmd[] = [["M", ...pts[0]!], ...pts.slice(1).map((p): PathCmd => ["L", ...p])]
  return { path: g.closed ? [...path, ["Z"]] : path, fill: g.fill }
}

/** Head length in world units: 12, a little longer on heavy lines. */
export const HEAD_SIZE = { thin: 12, regular: 12, bold: 15, heavy: 18 } as const
