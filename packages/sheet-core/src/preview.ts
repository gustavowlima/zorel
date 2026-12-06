// What a phone (or anything that only reads) shows of a saved sheet version, without the formula engine: the first tab's cached values.
import type { SheetSnapshot } from "@zorel/contracts/sheet"

const text = (v: SheetSnapshot["tabs"][number]["rows"][number][number]) => (v === null ? "" : String(v))

/** The first tab of a saved sheet's cached values (`values.tabs` of the file) as rows of text; null when the bytes are not a sheet's. */
export function sheetPreview(file: string): { tab: string; rows: string[][] } | null {
  try {
    const tab = (JSON.parse(file) as { values?: Partial<SheetSnapshot> }).values?.tabs?.[0]
    return tab ? { tab: tab.name, rows: tab.rows.map((r) => r.map(text)) } : null
  } catch {
    return null
  }
}
