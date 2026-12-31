// What a phone (or anything that only reads) shows of a saved sheet version, without the formula engine: the first tab's cached values.
import type { SheetSnapshot } from "@zorel/contracts/sheet"
import { formatCell, formatOfStyle } from "./format"
import { parseStyle } from "./style"
import { valuesOfFile } from "./table-file"

type SavedTab = SheetSnapshot["tabs"][number]

/** A value as a reader sees it: as typed, but a date is a day (its number says nothing) and a checkbox a tick or nothing. */
function shown(v: SavedTab["rows"][number][number], style: string | undefined): string {
  if (v === null) return ""
  if (typeof v === "number" && formatOfStyle(style) === "date") return formatCell(v, style, "en")
  return typeof v === "boolean" && parseStyle(style).k === "check" ? (v ? "✓" : "") : String(v)
}

/** A tab's cached values as rows of text. */
export const textRows = (tab: SavedTab, limits: { readonly rows?: number; readonly cols?: number } = {}): string[][] =>
  tab.rows.slice(0, limits.rows).map((row, r) =>
    row.slice(0, limits.cols).map((v, c) => shown(v, tab.styles?.[`${r},${c}`]))
  )

/** The first tab of a saved sheet as rows of text; null when the bytes are not a sheet's. */
export function sheetPreview(file: string): { tab: string; rows: string[][] } | null {
  const tab = valuesOfFile(file)?.tabs[0]
  return tab ? { tab: tab.name, rows: textRows(tab) } : null
}
