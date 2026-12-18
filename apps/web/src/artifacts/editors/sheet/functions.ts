// The Σ tool: which cells get a formula for the selection, and its text. Pure; the hook writes the cells.
import { functionToLocal, type Locale } from "@zorel/sheet-core"
import type { Rect } from "./model"
import { rangeText, type Pos } from "./selection"

/** The functions of the Σ menu, by their canonical (English) name; each shows in the person's language. */
export const SIGMA = [
  { id: "SUM", label: "fnSum" },
  { id: "AVERAGE", label: "fnAverage" },
  { id: "COUNT", label: "fnCount" },
  { id: "MAX", label: "fnMax" },
  { id: "MIN", label: "fnMin" }
] as const
export type SigmaId = (typeof SIGMA)[number]["id"]

export interface Placed {
  readonly at: Pos
  readonly range: Rect
}

/**
 * Where the formulas go. A block of rows: under each column. A single row: to its right. A single cell: it takes the run of numbers
 * above it (else to its left) and holds the formula itself. Nothing when there is no number to add.
 */
export function placeFunctions(rect: Rect, isNumber: (r: number, c: number) => boolean, cols: number): Placed[] {
  const [h, w] = [rect.r2 - rect.r1 + 1, rect.c2 - rect.c1 + 1]
  if (h === 1 && w === 1) {
    let r = rect.r1
    while (r > 0 && isNumber(r - 1, rect.c1)) r--
    if (r < rect.r1) return [{ at: { r: rect.r1, c: rect.c1 }, range: { ...rect, r1: r, r2: rect.r1 - 1 } }]
    let c = rect.c1
    while (c > 0 && isNumber(rect.r1, c - 1)) c--
    return c < rect.c1 ? [{ at: { r: rect.r1, c: rect.c1 }, range: { ...rect, c1: c, c2: rect.c1 - 1 } }] : []
  }
  if (h === 1) return rect.c2 + 1 < cols ? [{ at: { r: rect.r1, c: rect.c2 + 1 }, range: rect }] : []
  return Array.from({ length: w }, (_, i) => ({ at: { r: rect.r2 + 1, c: rect.c1 + i }, range: { ...rect, c1: rect.c1 + i, c2: rect.c1 + i } }))
}

/** The text a person would type for it, in their language. */
export const formulaText = (id: SigmaId, range: Rect, locale: Locale) => `=${functionToLocal(id, locale)}(${rangeText(range)})`
