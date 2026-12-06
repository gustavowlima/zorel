// The grid's geometry: fixed row height and column width, so which rows and columns are on screen is arithmetic and the
// DOM holds only those (plus a little overscan). 2,000 x 100 and 20,000 x 500 cost the same to draw.
// Rows are one height; columns have their own widths (stored in the live doc), so a column's place is a prefix sum.
export const ROW_H = 28
export const COL_W = 112 // the default width of a column
export const MIN_COL_W = 32
export const MAX_COL_W = 800
export const HEAD_W = 52
export const HEAD_H = 28
const OVERSCAN = 4

export interface Span { readonly start: number; readonly end: number } // end exclusive

/** The items of `count` (each `size` px) that show in a viewport `length` px long scrolled by `scroll` px. */
export function windowOf(scroll: number, length: number, size: number, count: number, overscan = OVERSCAN): Span {
  const first = Math.floor(Math.max(0, scroll) / size)
  const last = Math.ceil((Math.max(0, scroll) + length) / size)
  return { start: Math.max(0, first - overscan), end: Math.min(count, last + overscan) }
}

/** The scroll position that brings item `index` fully into view with the least movement (or `scroll` if it already is). */
export function scrollTo(index: number, size: number, scroll: number, length: number): number {
  const [from, to] = [index * size, (index + 1) * size]
  if (from < scroll) return from
  if (to > scroll + length) return to - length
  return scroll
}

/** The item under a pixel offset in the scrolling content (after the header), clamped to the existing items. */
export const indexAt = (offset: number, size: number, count: number) => Math.min(count - 1, Math.max(0, Math.floor(offset / size)))

/** The scroll position that brings the span [from, to) into view with the least movement; `inset` is a frozen band that covers the edge. */
export function scrollInto(from: number, to: number, scroll: number, length: number, inset = 0): number {
  if (from < scroll + inset) return Math.max(0, from - inset)
  if (to > scroll + length) return to - length
  return scroll
}

export const clampWidth = (px: number) => Math.round(Math.min(MAX_COL_W, Math.max(MIN_COL_W, px)))

/** Where the columns are: widths by id (the default for absent ones), `draft` being a width dragged but not yet saved. */
export interface Columns {
  readonly count: number
  readonly total: number
  width(c: number): number
  /** Left edge of column `c` (`x(count)` is the total). */
  x(c: number): number
  /** The column under an offset in the scrolling content (after the header), clamped. */
  at(offset: number): number
  window(scroll: number, length: number, overscan?: number): Span
}

export function columnsOf(ids: readonly string[], widths: Readonly<Record<string, number>> | undefined, draft: { c: number; w: number } | null = null): Columns {
  const edges = new Float64Array(ids.length + 1)
  for (let c = 0; c < ids.length; c++) edges[c + 1] = edges[c]! + (draft?.c === c ? draft.w : (widths?.[ids[c]!] ?? COL_W))
  const at = (offset: number) => {
    let [lo, hi] = [0, Math.max(0, ids.length - 1)]
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (edges[mid]! <= offset) lo = mid
      else hi = mid - 1
    }
    return lo
  }
  return {
    count: ids.length,
    total: edges[ids.length]!,
    width: (c) => edges[c + 1]! - edges[c]!,
    x: (c) => edges[c]!,
    at,
    window: (scroll, length, overscan = OVERSCAN) => ({ start: Math.max(0, at(Math.max(0, scroll)) - overscan), end: Math.min(ids.length, at(Math.max(0, scroll) + length) + 1 + overscan) })
  }
}
