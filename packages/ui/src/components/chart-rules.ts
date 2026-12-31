// The chart's pure rules (ported from the GPUI client's ui/chart.rs): a round axis top, a monotone curve that never leaves
// its points, and the columns whose labels the axis names (never two that overlap).

/** The axis names at most this many columns. */
export const MOST_TICKS = 6
/** The gap kept between two axis labels, in px. */
export const LABEL_GAP = 8

/** A round top for a value axis: the peak rounded up to a short step of its power of ten, so the lines fill the plot (its half reads round too). */
export function niceTop(peak: number): number {
  if (!(peak > 0)) return 1
  const unit = 10 ** Math.floor(Math.log10(peak))
  const top = [1, 2, 3, 4, 5, 6, 8, 10].map((m) => m * unit).find((t) => t >= peak * 0.999)
  return top ?? 10 * unit
}

export interface Point {
  x: number
  y: number
}

const n2 = (v: number) => Math.round(v * 100) / 100

/** A straight polyline path through `pts` (a limit's history, where a reset is a drop). */
export function linePath(pts: Point[]): string {
  return pts.map((p, i) => `${i === 0 ? "M" : "L"}${n2(p.x)} ${n2(p.y)}`).join(" ")
}

/**
 * A monotone cubic through `pts` (Fritsch-Carlson): smooth, and never past its points, so a line of values at or over zero
 * never dips under the baseline. The tangents are limited so a segment never overshoots.
 */
export function monotonePath(pts: Point[]): string {
  const n = pts.length
  if (n === 0) return ""
  const first = pts[0]!
  if (n < 2) return `M${n2(first.x)} ${n2(first.y)}`
  const dx: number[] = []
  const m: number[] = []
  for (let i = 0; i < n - 1; i++) {
    const a = pts[i]!
    const b = pts[i + 1]!
    const d = b.x - a.x
    dx.push(d)
    m.push(d > 0 ? (b.y - a.y) / d : 0)
  }
  const t = new Array<number>(n).fill(0)
  t[0] = m[0]!
  t[n - 1] = m[n - 2]!
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1]! * m[i]! <= 0 ? 0 : (m[i - 1]! + m[i]!) / 2
  for (let k = 0; k < n - 1; k++) {
    if (m[k] === 0) {
      t[k] = 0
      t[k + 1] = 0
      continue
    }
    const a = t[k]! / m[k]!
    const b = t[k + 1]! / m[k]!
    const s = a * a + b * b
    if (s > 9) {
      const q = 3 / Math.sqrt(s)
      t[k] = q * a * m[k]!
      t[k + 1] = q * b * m[k]!
    }
  }
  let path = `M${n2(first.x)} ${n2(first.y)}`
  for (let k = 0; k < n - 1; k++) {
    const a = pts[k]!
    const b = pts[k + 1]!
    const h = (b.x - a.x) / 3
    path += ` C${n2(a.x + h)} ${n2(a.y + h * t[k]!)} ${n2(b.x - h)} ${n2(b.y - h * t[k + 1]!)} ${n2(b.x)} ${n2(b.y)}`
  }
  return path
}

/**
 * The columns whose labels the axis shows, at most `MOST_TICKS`: `keep` first (the ends, today), then every few columns,
 * each only where its label has room. `xs` are the columns' centres and `width` the plot's, in px; `label` is the widest
 * label. A label is centred on its column but held inside the plot (the ends sit on its edges), and needs `LABEL_GAP` to
 * the next: no two ever overlap.
 */
export function ticks(xs: number[], width: number, label: number, keep: number[]): number[] {
  const columns = xs.length
  if (columns === 0) return []
  const left = (i: number) => Math.min(Math.max(xs[i]! - label / 2, 0), Math.max(width - label, 0))
  const room = (taken: number[], i: number) => taken.every((t) => Math.abs(left(t) - left(i)) >= label + LABEL_GAP)
  const taken: number[] = []
  for (const i of keep) if (i < columns && !taken.includes(i) && room(taken, i)) taken.push(i)
  const step = Math.max(Math.ceil(Math.max(columns - 1, 0) / (MOST_TICKS - 1)), 1)
  for (let i = 0; i < columns; i += step) {
    if (taken.length >= MOST_TICKS) break
    if (room(taken, i)) taken.push(i)
  }
  return taken.sort((a, b) => a - b)
}

/** A value of a series at a fractional column (between two columns, the straight line between them). */
export function valueBetween(values: number[], at: number): number {
  const i = Math.max(Math.floor(at), 0)
  const a = values[i] ?? 0
  const b = values[i + 1] ?? a
  return a + (b - a) * (at - i)
}

/** The readout's column, from the pointer's x (0..1 across the plot): the nearest column centre. */
export function nearestColumn(columns: number, x: number): number {
  if (columns <= 1) return 0
  return Math.min(columns - 1, Math.max(0, Math.round(Math.min(1, Math.max(0, x)) * (columns - 1))))
}

/** Where column `i` of `columns` sits across the plot (0..1); one column sits in the middle. */
export const columnX = (i: number, columns: number): number => (columns <= 1 ? 0.5 : i / (columns - 1))

/** The key a slider takes to a column: Left/Right step one, Home/End jump to the ends; undefined for any other key. */
export function keyColumn(key: string, current: number, last: number): number | undefined {
  switch (key) {
    case "ArrowLeft":
      return Math.max(current - 1, 0)
    case "ArrowRight":
      return Math.min(current + 1, last)
    case "Home":
      return 0
    case "End":
      return last
    default:
      return undefined
  }
}
