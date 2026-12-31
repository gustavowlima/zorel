// Snapshots: saved versions and exports carry cached values (SheetSnapshot from the contracts); csv text out (the server reads csv files).
// xlsx bytes are unzipped by the caller (server) into a SheetSnapshot; this module turns snapshots into workbooks.
import type { SheetSnapshot } from "@zorel/contracts/sheet"
import { Engine } from "./formula/engine"
import { usedRange } from "./outline"
import { parseStyle, styleId } from "./style"
import { cellKey, isError, LIMITS, SheetError, type CellValue, type Workbook } from "./types"
import { makeTab, positionOf, randomId, checkLimits, type IdGen } from "./workbook"

/** Rows of values -> a workbook (formulas are gone: a snapshot holds values). */
export function fromSnapshot(snap: SheetSnapshot, o: { idGen?: IdGen } = {}): Workbook {
  if (!snap.tabs.length) throw new SheetError("a workbook needs at least one tab")
  const wb: Workbook = { tabOrder: [], tabs: {} }
  for (const t of snap.tabs) {
    const rows = Math.min(Math.max(t.rows.length, 1), LIMITS.rows + 1)
    const width = t.rows.reduce((w, r) => Math.max(w, r.length), 1)
    if (rows > LIMITS.rows || width > LIMITS.cols) throw new SheetError("the sheet is larger than the limits")
    const tab = makeTab(t.name, Math.max(rows, 100), Math.max(width, 26), o.idGen ?? randomId, wb.tabOrder)
    for (const [r, row] of t.rows.entries()) {
      for (const [c, v] of row.entries()) {
        if (v !== null) tab.cells[cellKey(tab.rows[r]!, tab.cols[c]!)] = { v }
      }
    }
    for (const [at, id] of Object.entries(t.styles ?? {})) {
      const [r, c] = at.split(",").map(Number) as [number, number]
      const rowId = tab.rows[r], colId = tab.cols[c], s = styleId(parseStyle(id)) // an id is re-read: only a valid style is kept
      if (rowId === undefined || colId === undefined || s === undefined) continue
      const key = cellKey(rowId, colId)
      tab.cells[key] = { ...tab.cells[key], s }
    }
    wb.tabs[tab.id] = tab
    wb.tabOrder.push(tab.id)
  }
  checkLimits(wb)
  return wb
}

/** Workbook -> cached values (errors become their code text). Empty tabs give no rows. */
export function toSnapshot(wb: Workbook, engine: Engine = new Engine(wb)): SheetSnapshot {
  return {
    tabs: wb.tabOrder.map((id) => {
      const tab = wb.tabs[id]!
      const box = usedRange(tab)
      const rows: CellValue[][] = []
      if (box) {
        for (let r = 0; r <= box.r2; r++) {
          const row: CellValue[] = []
          for (let c = 0; c <= box.c2; c++) {
            const v = engine.value(id, tab.rows[r]!, tab.cols[c]!)
            row.push(isError(v) ? v.error : v)
          }
          rows.push(row)
        }
      }
      const styles: Record<string, string> = {}
      for (const [k, cell] of Object.entries(tab.cells)) {
        if (cell.s === undefined) continue
        const [rowId, colId] = k.split(":") as [string, string]
        const [r, c] = [positionOf(tab.rows, rowId), positionOf(tab.cols, colId)]
        if (r >= 0 && c >= 0) styles[`${r},${c}`] = cell.s
      }
      return { name: tab.name, rows, ...(Object.keys(styles).length ? { styles } : {}) }
    })
  }
}

const PLAIN_NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i
const quote = (v: CellValue) => {
  // Excel runs a text cell that starts like this as a formula; the leading ' makes it text.
  const s = v === null ? "" : typeof v === "string" && /^[=+\-@\t\r]/.test(v) && !PLAIN_NUMBER.test(v) ? `'${v}` : String(v)
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}
/** Rows -> CSV text with `,` and CRLF. */
export const toCsv = (rows: readonly (readonly CellValue[])[]) => rows.map((r) => r.map(quote).join(",")).join("\r\n")
