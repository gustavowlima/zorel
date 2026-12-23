// The grid's geometry: which rows and columns are on screen is arithmetic and the DOM holds only those (plus a little
// overscan). 2,000 x 100 and 20,000 x 500 cost the same to draw. Sizes are the sheet's (in the live doc), so a place is a prefix sum.
import type { RowMap } from "./row-map"

export const ROW_H = 28
export const COL_W = 112 // the default width of a column
export const MIN_ROW_H = 20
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

/** The scroll position that brings the span [from, to) into view with the least movement; `inset` is a frozen band that covers the edge. */
export function scrollInto(from: number, to: number, scroll: number, length: number, inset = 0): number {
  if (from < scroll + inset) return Math.max(0, from - inset)
  if (to > scroll + length) return to - length
  return scroll
}

export const clampWidth = (px: number) => Math.round(Math.min(MAX_COL_W, Math.max(MIN_COL_W, px)))
export const clampHeight = (px: number) => Math.round(Math.min(MAX_COL_W, Math.max(MIN_ROW_H, px)))

/** Where the items of one axis are (columns, or the rows on screen): each has its own size, a hidden column has none. */
export interface Track {
  readonly count: number
  readonly total: number
  size(i: number): number
  /** The leading edge of item `i` (`pos(count)` is the total). */
  pos(i: number): number
  /** The item under an offset in the scrolling content (after the header), clamped; never one of no size. */
  at(offset: number): number
  window(scroll: number, length: number, overscan?: number): Span
}

/** A size being dragged and not yet saved. */
export type Draft = { readonly i: number; readonly px: number } | null

function trackOf(count: number, sizeOf: (i: number) => number): Track {
  const edges = new Float64Array(count + 1)
  for (let i = 0; i < count; i++) edges[i + 1] = edges[i]! + sizeOf(i)
  const size = (i: number) => edges[i + 1]! - edges[i]!
  const under = (offset: number) => {
    let [lo, hi] = [0, Math.max(0, count - 1)]
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (edges[mid]! <= offset) lo = mid
      else hi = mid - 1
    }
    return lo
  }
  return {
    count,
    total: edges[count]!,
    size,
    pos: (i) => edges[i]!,
    at(offset) {
      let i = under(offset)
      while (i > 0 && size(i) === 0) i--
      while (i < count - 1 && size(i) === 0) i++
      return i
    },
    window: (scroll, length, overscan = OVERSCAN) => ({ start: Math.max(0, under(Math.max(0, scroll)) - overscan), end: Math.min(count, under(Math.max(0, scroll) + length) + 1 + overscan) })
  }
}

/** The columns: widths by id (the default for absent ones), none for a hidden one. */
export const columnsOf = (ids: readonly string[], widths?: Readonly<Record<string, number>>, draft: Draft = null, hidden?: Readonly<Record<string, true>>): Track =>
  trackOf(ids.length, (c) => (hidden?.[ids[c]!] ? 0 : draft?.i === c ? draft.px : (widths?.[ids[c]!] ?? COL_W)))

/** The rows on screen (`map` leaves the hidden ones out): heights by id. `draft` names a real row. */
export const rowsOf = (map: Pick<RowMap, "count" | "at">, ids: readonly string[], heights?: Readonly<Record<string, number>>, draft: Draft = null): Track =>
  trackOf(map.count, (d) => (draft?.i === map.at(d) ? draft.px : (heights?.[ids[map.at(d)]!] ?? ROW_H)))
