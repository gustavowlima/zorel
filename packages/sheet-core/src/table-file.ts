// Data tables were a kind of their own until they became sheets. Their saved versions (`zorel-table` JSON) stay as they were
// written, so this reads one as a workbook: one tab, a header row, a row per record. Everything is derived from the table's own
// ids, so two versions of one table compare cell by cell and a comment on a record finds its row.
import type { SheetSnapshot } from "@zorel/contracts/sheet"
import { PALETTE, type SheetColor, styleId } from "./style"
import { cellKey, type CellValue, type Rule, type Tab, type Workbook } from "./types"

export const TABLE_FORMAT = "zorel-table"
const TAB = "table"
const HEAD = "head"
/** An empty sheet's size: a small table gets the same room to grow. */
const MIN = { rows: 100, cols: 26 }
const DAY_MS = 86_400_000
const EPOCH_SERIAL = 25_569 // 1970-01-01

type Raw = Readonly<Record<string, unknown>>
interface Field { readonly id: string; readonly name: string; readonly type: string; readonly options: ReadonlyArray<{ id: string; label: string; color: string }>; readonly width?: number }

export interface ConvertedTable {
  readonly workbook: Workbook
  /** Where a comment on a record (or one field of it) points now; null when that record or field is not in the table. */
  at(record: string, field?: string): { tab: string; row: string; col: string } | null
}

const isRaw = (x: unknown): x is Raw => typeof x === "object" && x !== null && !Array.isArray(x)
const list = (x: unknown): Raw[] => (Array.isArray(x) ? x.filter(isRaw) : [])
const text = (x: unknown) => (typeof x === "string" ? x : "")

/** The table's ids as row or column ids, `total` of them: one that a sheet cannot hold gets its position, the spare ones at the end too. */
function sheetIds(ids: readonly string[], total: number, taken: string[] = []): string[] {
  const out = new Set<string>(taken)
  const own = new Set(ids)
  for (let i = 0; out.size < total; i++) {
    let id = ids[i] ?? ""
    if (!/^[\w-]{1,40}$/.test(id) || out.has(id)) for (id = `n${i}`; out.has(id) || own.has(id); ) id += "_"
    out.add(id)
  }
  return [...out]
}

const fieldOf = (r: Raw): Field => ({
  id: text(r.id), name: text(r.name), type: text(r.type),
  options: list(r.options).map((o) => ({ id: text(o.id), label: text(o.label), color: text(o.color) })),
  ...(typeof r.width === "number" && { width: r.width })
})

const TYPE_WIDTH: Readonly<Record<string, number>> = { text: 280, number: 150, date: 160, checkbox: 110 }

/** How each type's values read as cells; a type not here (or a value that does not fit) stays the text it was. */
const VALUES: Readonly<Record<string, (v: unknown, f: Field) => CellValue>> = {
  checkbox: (v) => v === true,
  select: (v, f) => f.options.find((o) => o.id === v)?.label ?? plain(v),
  date: (v) => {
    const at = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(`${v}T00:00:00Z`) : Number.NaN
    return Number.isNaN(at) ? plain(v) : at / DAY_MS + EPOCH_SERIAL
  }
}
const plain = (v: unknown) => (typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? v : null)

/** A table as a workbook; null when it is not one. The filter and sort of its views are not kept: in a sheet those belong to a person. */
export function convertTable(table: unknown): ConvertedTable | null {
  if (!isRaw(table) || !Array.isArray(table.fields) || !Array.isArray(table.records)) return null
  const view: Raw = list(table.views)[0] ?? {}
  const order = Array.isArray(view.order) ? view.order : []
  const place = (f: Field) => { const i = order.indexOf(f.id); return i < 0 ? order.length : i }
  const fields = list(table.fields).map(fieldOf).sort((a, b) => place(a) - place(b))
  const records = list(table.records)
  const cols = sheetIds(fields.map((f) => f.id), Math.max(MIN.cols, fields.length))
  const rows = sheetIds(records.map((r) => text(r.id)), Math.max(MIN.rows, records.length + 1), [HEAD])

  const tab: Tab = { id: TAB, name: "Sheet1", rows, cols, cells: {}, freeze: { rows: 1, cols: 0 } }
  const [widths, hidden, lists, rules]: [Record<string, number>, Record<string, true>, Record<string, string[]>, Record<string, Rule>] = [{}, {}, {}, {}]
  const viewWidths = isRaw(view.widths) ? view.widths : {}
  const viewHidden = Array.isArray(view.hidden) ? view.hidden : []
  fields.forEach((f, c) => {
    const col = cols[c]!
    const width = viewWidths[f.id] ?? f.width ?? TYPE_WIDTH[f.type] ?? 180
    if (typeof width === "number" && Number.isFinite(width)) widths[col] = Math.round(width)
    if (viewHidden.includes(f.id)) hidden[col] = true
    if (f.type === "select") {
      lists[col] = [...new Set(f.options.map((o) => o.label))]
      for (const o of f.options) {
        const s = (PALETTE as readonly string[]).includes(o.color) ? styleId({ fc: o.color as SheetColor }) : undefined
        const n = Object.keys(rules).length + 1
        if (s && o.label) rules[`r${n}`] = { n, area: { cols: [col, col] }, when: { op: "equals", a: o.label }, s }
      }
    }
    const s = styleId(f.type === "checkbox" ? { k: "check" } : f.type === "select" ? { k: `list:${col}` } : f.type === "date" ? { f: "date" } : {})
    tab.cells[cellKey(HEAD, col)] = { v: f.name, s: "b" }
    records.forEach((r, i) => {
      const raw = isRaw(r.cells) ? r.cells[f.id] : undefined
      const v = raw === undefined && f.type !== "checkbox" ? null : (VALUES[f.type] ?? plain)(raw, f)
      if (v === null && s === undefined) return
      tab.cells[cellKey(rows[i + 1]!, col)] = { ...(v !== null && { v }), ...(s !== undefined && { s }) }
    })
  })
  if (Object.keys(hidden).length < fields.length) tab.hiddenCols = hidden
  Object.assign(tab, { widths, lists, rules })

  const rowOf = new Map(records.map((r, i) => [text(r.id), rows[i + 1]!]))
  const colOf = new Map(fields.map((f, i) => [f.id, cols[i]!]))
  return {
    workbook: { tabOrder: [TAB], tabs: { [TAB]: tab } },
    at: (record, field) => {
      const [row, col] = [rowOf.get(record), field === undefined ? cols[0] : colOf.get(field)]
      return row !== undefined && col !== undefined ? { tab: TAB, row, col } : null
    }
  }
}

const parsed = (file: string): Raw | null => {
  try {
    const raw: unknown = JSON.parse(file)
    return isRaw(raw) ? raw : null
  } catch {
    return null
  }
}

/** The workbook of a saved version (a sheet's, or a table's from before); null when the text is neither, or is from a newer format. */
export function workbookOfFile(file: string): Workbook | null {
  const raw = parsed(file)
  if (raw?.format === TABLE_FORMAT) return convertTable(raw)?.workbook ?? null
  return raw?.format === "zorel-sheet" && raw.version === 1 && raw.workbook ? (raw.workbook as Workbook) : null
}

/** The cached values of a saved version, for anything that only reads: no formula runs (a table never had one). */
export function valuesOfFile(file: string): SheetSnapshot | null {
  const raw = parsed(file)
  if (raw?.format !== TABLE_FORMAT) return raw && isRaw(raw.values) && Array.isArray(raw.values.tabs) ? (raw.values as unknown as SheetSnapshot) : null
  const tab = convertTable(raw)?.workbook.tabs[TAB]
  if (!tab) return null
  const cols = tab.cols.slice(0, list(raw.fields).length)
  const rows = tab.rows.slice(0, list(raw.records).length + 1)
  const styles: Record<string, string> = {}
  const values = rows.map((row, r) => cols.map((col, c) => {
    const cell = tab.cells[cellKey(row, col)]
    if (cell?.s) styles[`${r},${c}`] = cell.s
    return cell?.v ?? null
  }))
  return { tabs: [{ name: tab.name, rows: values, styles }] }
}
