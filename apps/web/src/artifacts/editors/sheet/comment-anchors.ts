// Comment anchors of a sheet (spec 044, comments.md section 2): a cell or a range is the tab, row and column ids, so it follows
// an insert, a delete or a sort by itself. This file is the pure part: a selection to an anchor, an anchor to where it is now
// (or null when its tab, row or column is gone), the markers to draw, the label and the reading order.
import type { Anchor, Thread } from "@zorel/client"
import { MAX_QUOTE } from "@zorel/client"
import { ANCHOR_VERSION } from "@zorel/comment-core"
import { a1Of, LIMITS, type Tab, type Workbook } from "@zorel/sheet-core"
import type { Rect } from "./model"
import { rangeText } from "./selection"

/** Where a sheet anchor is now: its tab and the cells it covers. */
export interface Place extends Rect { readonly tab: string }
export type SheetAnchor = Extract<Anchor, { kind: "sheet" }>

/** The anchor of `rect` in `tab` (one cell when it is one), with what the first cell says as the quote. */
export function anchorOf(tab: Tab, rect: Rect, text: string): SheetAnchor | null {
  const [row, col, rowEnd, colEnd] = [tab.rows[rect.r1], tab.cols[rect.c1], tab.rows[rect.r2], tab.cols[rect.c2]]
  if (!row || !col || !rowEnd || !colEnd) return null
  const quote = text.replace(/\s+/g, " ").trim().slice(0, MAX_QUOTE)
  const range = rect.r1 !== rect.r2 || rect.c1 !== rect.c2
  return { kind: "sheet", v: ANCHOR_VERSION, tab: tab.id, row, col, ...(range && { rowEnd, colEnd }), ...(quote && { quote }) }
}

/** Where the anchor is now, or null when its tab, row or column was deleted. Another kind's anchor is null too. */
export function placeOf(wb: Workbook, anchor: Anchor): Place | null {
  const tab = anchor.kind === "sheet" ? wb.tabs[anchor.tab] : undefined
  if (anchor.kind !== "sheet" || !tab) return null
  // ponytail: indexOf per anchor (a sheet has few threads); an index per tab if one ever holds thousands
  const [r1, c1] = [tab.rows.indexOf(anchor.row), tab.cols.indexOf(anchor.col)]
  const [r2, c2] = anchor.rowEnd === undefined ? [r1, c1] : [tab.rows.indexOf(anchor.rowEnd), tab.cols.indexOf(anchor.colEnd ?? "")]
  if (r1 < 0 || c1 < 0 || r2 < 0 || c2 < 0) return null
  return { tab: tab.id, r1: Math.min(r1, r2), c1: Math.min(c1, c2), r2: Math.max(r1, r2), c2: Math.max(c1, c2) }
}

/** The threads whose target is gone. A workbook with no tab has not loaded yet: nothing is gone then. */
export const goneThreads = (threads: readonly Pick<Thread, "id" | "anchor">[], wb: Workbook): ReadonlySet<string> =>
  wb.tabOrder.length === 0 ? new Set() : new Set(threads.flatMap((t) => (t.anchor.kind === "sheet" && placeOf(wb, t.anchor) === null ? [t.id] : [])))

/** "B4", "B4:C6", with the tab ("Sheet1!B4") when the sheet has more than one. Undefined when the target is gone. */
export function labelOf(wb: Workbook, anchor: Anchor): string | undefined {
  const place = placeOf(wb, anchor)
  if (!place) return undefined
  const text = rangeText(place)
  return wb.tabOrder.length > 1 ? `${wb.tabs[place.tab]!.name}!${text}` : text
}

/** Reading order: tab by tab, row by row, left to right. */
export function rankOf(wb: Workbook, anchor: Anchor): number | undefined {
  const place = placeOf(wb, anchor)
  return place ? (wb.tabOrder.indexOf(place.tab) * LIMITS.rows + place.r1) * LIMITS.cols + place.c1 : undefined
}

export interface Marker { readonly thread: string; readonly r: number; readonly c: number; readonly resolved: boolean; readonly active: boolean; readonly cell: string }

/**
 * One marker per cell that holds a thread on this tab, at the first cell of its range. Resolved threads draw none unless the
 * panel shows them (`showResolved`) or it is the active one; an open thread wins the cell over a resolved one, the active over both.
 */
export function markersOf(threads: readonly Thread[], wb: Workbook, tabId: string, showResolved: boolean, active: string | null): Marker[] {
  const byCell = new Map<string, Marker>()
  const rank = (x: Marker) => (x.active ? 2 : x.resolved ? 0 : 1)
  for (const t of threads) {
    const place = placeOf(wb, t.anchor)
    if (!place || place.tab !== tabId || (!showResolved && t.status === "resolved" && t.id !== active)) continue
    const next: Marker = { thread: t.id, r: place.r1, c: place.c1, resolved: t.status === "resolved", active: t.id === active, cell: a1Of(place.r1, place.c1) }
    const key = `${next.r}:${next.c}`
    const had = byCell.get(key)
    if (!had || rank(next) > rank(had)) byCell.set(key, next)
  }
  return [...byCell.values()]
}
