// The sheet's colours for the shared picker: the nine palette ids (stored as ids, drawn with the tokens sheet.css maps them to),
// "none" to clear, names in the person's language, and the colours the workbook already uses.
import { PALETTE, parseStyle, type Workbook } from "@zorel/sheet-core"
import { NONE, pm } from "../../shared/color-picker"
import { m } from "./messages"

export type ColorField = "tc" | "fc"

/** The picker's palette: "none" first (clears the colour), then the nine ids. */
export const PALETTE_ROW: readonly string[] = [NONE, ...PALETTE]

/** The colour a value is drawn with in a swatch. */
export const cssOf = (value: string): string => (value === NONE ? "transparent" : value.startsWith("#") ? value : `var(--palette-c-${value})`)

export const nameOf = (value: string): string => (value === NONE ? pm("none") : value.startsWith("#") ? value : m(`color_${value}` as "color_gray"))

/** What picking a swatch writes: `null` clears the colour; an id or a hex is stored as it is (the model canonicalises it). */
export const patchOf = (field: ColorField, value: string) => ({ [field]: value === NONE ? null : value })

/** The colours present in the workbook (palette ids and hex), the most used first, then by first appearance. */
export function usedColors(wb: Workbook): string[] {
  const count = new Map<string, number>()
  for (const tab of Object.values(wb.tabs)) {
    for (const cell of Object.values(tab.cells)) {
      if (cell.s === undefined) continue
      const { tc, fc } = parseStyle(cell.s)
      for (const c of [tc, fc]) if (c) count.set(c, (count.get(c) ?? 0) + 1)
    }
  }
  return [...count].sort((a, b) => b[1] - a[1]).map(([c]) => c)
}
