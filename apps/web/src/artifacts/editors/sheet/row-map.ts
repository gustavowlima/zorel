// Which rows the grid draws and where: the view (filters and a sort, see sheet-core/view.ts) shows some rows of the tab in
// some order. A selection and every edit stay in real row indexes (the workbook's); the grid alone turns them into screen
// positions through a RowMap. With no view the map is the identity and costs nothing.
import type { Rect } from "./model"
import type { Sel } from "./selection"
import { clampPos } from "./selection"

export interface RowMap {
  /** Rows on screen. */
  readonly count: number
  /** False when every row shows in its own order (no filter, no sort, nothing hidden). */
  readonly changed: boolean
  /** The real row at screen position `d`. */
  at(d: number): number
  /** The screen position of real row `r`, or -1 when it is hidden. */
  of(r: number): number
  /** The screen position of the first shown row at or after real row `r` (the last one when none is). */
  nearest(r: number): number
  /** Maximal runs of shown rows, by real index, inside [r1, r2]: what an edit over a selection may touch. */
  runs(r1: number, r2: number): Array<readonly [number, number]>
  /** The selection rectangle as boxes in screen rows: one per run of rows that are next to each other on screen. */
  boxes(rect: Rect): Rect[]
}

export const identityRows = (total: number): RowMap => ({
  count: total,
  changed: false,
  at: (d) => d,
  of: (r) => (r < total ? r : -1),
  nearest: (r) => Math.min(Math.max(0, r), Math.max(0, total - 1)),
  runs: (r1, r2) => [[r1, r2]],
  boxes: (rect) => [rect]
})

/** `shown` are the real rows in screen order (from `visibleRows`); null is the identity. */
export function rowMapOf(shown: readonly number[] | null, total: number): RowMap {
  if (!shown) return identityRows(total)
  const place = new Int32Array(total).fill(-1)
  shown.forEach((r, d) => {
    place[r] = d
  })
  const nearest = (r: number) => {
    for (let i = Math.max(0, r); i < total; i++) if (place[i]! >= 0) return place[i]!
    return Math.max(0, shown.length - 1)
  }
  return {
    count: shown.length,
    changed: true,
    at: (d) => shown[d] ?? total - 1,
    of: (r) => place[r] ?? -1,
    nearest,
    runs(r1, r2) {
      const out: Array<readonly [number, number]> = []
      let start = -1
      for (let r = r1; r <= r2 + 1; r++) {
        const on = r <= r2 && (place[r] ?? -1) >= 0
        if (on && start < 0) start = r
        if (!on && start >= 0) out.push([start, r - 1]), (start = -1)
      }
      return out
    },
    boxes(rect) {
      const screen: number[] = []
      for (let r = rect.r1; r <= Math.min(rect.r2, total - 1); r++) if (place[r]! >= 0) screen.push(place[r]!)
      screen.sort((a, b) => a - b)
      const out: Rect[] = []
      for (const d of screen) {
        const last = out[out.length - 1]
        if (last && last.r2 === d - 1) out[out.length - 1] = { ...last, r2: d }
        else out.push({ ...rect, r1: d, r2: d })
      }
      return out
    }
  }
}

/** Runs `move` (a movement over the cells that show) on screen positions and returns the result in real rows and columns (`cols` maps the columns the same way). */
export function moveOnScreen(rows: RowMap, sel: Sel, cols: RowMap, move: (screen: Sel, dims: { rows: number; cols: number }) => Sel): Sel {
  const dims = { rows: rows.count, cols: cols.count }
  if (!rows.changed && !cols.changed) return move(sel, dims)
  const toScreen = (p: { r: number; c: number }) => clampPos({ r: rows.nearest(p.r), c: cols.nearest(p.c) }, dims)
  const next = move({ anchor: toScreen(sel.anchor), focus: toScreen(sel.focus) }, dims)
  return { anchor: { r: rows.at(next.anchor.r), c: cols.at(next.anchor.c) }, focus: { r: rows.at(next.focus.r), c: cols.at(next.focus.c) } }
}
