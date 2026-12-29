// A workbook to and from the files people exchange: csv of one tab, and xlsx with its formulas. SheetJS (the community build) reads
// them: values, formulas, number formats, sizes and hidden rows and columns, no look. ExcelJS writes them, with the look too.
import {
  boundsOf, cellKey, Engine, findTab, formatOfStyle, FUNCTION_NAMES, formatCell, isError, kindOfCondition, LIMITS, makeTab, mapNode, parseFormula, parseStyle, randomId, SheetError, styleId, toCanonical, toCsv, toDisplay,
  usedRange, type ColorId, type Condition, type Locale, type Node, type SheetColor, type Style, type Tab, type Workbook
} from "@zorel/sheet-core"
import type ExcelJS from "exceljs"
import * as XLSX from "xlsx"
import { checkZip } from "#server/workspace/sheet-read"

// ---- out -------------------------------------------------------------------------------------------------------------

/** One tab as csv, for other programs to read: plain numbers, ISO dates, TRUE and FALSE. The BOM makes Excel read it as UTF-8. */
export function exportCsv(wb: Workbook, tabName?: string): string {
  const tab = (tabName === undefined ? undefined : findTab(wb, tabName)) ?? wb.tabs[wb.tabOrder[0]!]!
  const engine = new Engine(wb)
  const box = usedRange(tab)
  const rows = tab.rows.slice(0, box ? box.r2 + 1 : 0).map((rowId) =>
    tab.cols.slice(0, box!.c2 + 1).map((colId) => {
      const v = engine.value(tab.id, rowId, colId)
      const s = tab.cells[cellKey(rowId, colId)]?.s
      return typeof v === "number" && formatOfStyle(s) !== "date" ? v : formatCell(v, s, "en") // the English forms are the ISO ones
    })
  )
  return `\uFEFF${toCsv(rows)}`
}

const CURRENCY: Readonly<Record<Locale, string>> = { en: '"$"', "pt-BR": '"R$" ' }
const DATE: Readonly<Record<Locale, string>> = { en: "yyyy-mm-dd", "pt-BR": "dd/mm/yyyy" }
const places = (d: number) => (d ? `.${"0".repeat(d)}` : "")

/** The Excel number format that shows what the cell shows here. */
function numberFormat(id: string | undefined, locale: Locale): string | undefined {
  const { f, d } = parseStyle(id)
  if (!f) return d === undefined ? undefined : `0${places(d)}`
  if (f === "date") return DATE[locale]
  if (f === "text") return "@"
  const n = `#,##0${places(d ?? 2)}`
  return f === "currency" ? CURRENCY[locale] + n : f === "percent" ? `${n}%` : n
}

const EXCEL_ERRORS: ReadonlySet<string> = new Set(["#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#N/A"])
/** Functions Excel added after 2007: in the file they carry a prefix, or Excel shows #NAME?. */
const LATER = /\b(CONCAT|TEXTJOIN|IFS|MAXIFS|MINIFS|XLOOKUP|IFNA|DAYS)\(/g
const excelFormula = (text: string) => text.split(/("(?:[^"]|"")*")/).map((part, i) => (i % 2 ? part : part.replace(LATER, "_xlfn.$1("))).join("")

/** Names Excel takes: 31 characters, none of []:*?/\\, no two alike. */
function excelNames(wb: Workbook): Workbook {
  const taken = new Set<string>()
  const tabs = Object.fromEntries(wb.tabOrder.map((id) => {
    const base = wb.tabs[id]!.name.replace(/[[\]:*?/\\]/g, " ").replace(/^'+|'+$/g, "").trim().slice(0, 31) || "Sheet"
    let name = base
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base.slice(0, 27)} ${n}`
    taken.add(name.toLowerCase())
    return [id, { ...wb.tabs[id]!, name }]
  }))
  return { ...wb, tabs }
}

/** The palette on white paper (the app's own tones are for a dark screen): ink for text, and for a fill the 30% tint the grid draws. */
const INK: Readonly<Record<ColorId, string>> = { gray: "5f5f61", red: "c0392f", orange: "b4552b", yellow: "9a6200", green: "1f7f4c", teal: "1f7a5a", blue: "2b66b1", purple: "5e52b8", pink: "ad3f6d" }
const hexOf = (color: SheetColor) => (color.startsWith("#") ? color.slice(1) : INK[color as ColorId])
const tint = (hex: string) => hex.replace(/../g, (pair) => Math.round(255 - (255 - Number.parseInt(pair, 16)) * 0.3).toString(16).padStart(2, "0"))
const argb = (hex: string) => ({ argb: `FF${hex.toUpperCase()}` })

/** Bold, italic, strike, underline and the text colour, for a cell or a rule. */
const fontOf = ({ b, i, u, x, tc }: Style): Partial<ExcelJS.Font> => ({ ...(b && { bold: true }), ...(i && { italic: true }), ...(u && { underline: true }), ...(x && { strike: true }), ...(tc && { color: argb(hexOf(tc)) }) })
const LINE = { style: "thin", color: argb("808080") } as const

function lookOf(id: string, locale: Locale): Partial<ExcelJS.Style> {
  const s = parseStyle(id)
  const z = numberFormat(id, locale)
  const font = fontOf(s)
  return {
    ...(z && { numFmt: z }),
    ...(Object.keys(font).length > 0 && { font: { name: "Calibri", size: 11, ...font } }),
    ...(s.fc && { fill: { type: "pattern", pattern: "solid", fgColor: argb(tint(hexOf(s.fc))) } }),
    ...(s.bd && { border: { ...(s.bd.includes("t") && { top: LINE }), ...(s.bd.includes("r") && { right: LINE }), ...(s.bd.includes("b") && { bottom: LINE }), ...(s.bd.includes("l") && { left: LINE }) } }),
    alignment: { vertical: s.va ?? "middle", ...(s.al && { horizontal: s.al }), ...(s.wr && { wrapText: true }) }
  }
}

const quoted = (text: string) => `"${text.replaceAll('"', '""')}"`

/** A rule's test as an Excel formula about `at`, the first cell of its area; undefined when an operand is missing. */
function ruleFormula(when: Condition, at: string): string | undefined {
  const kind = kindOfCondition(when)
  if (when.op === "empty") return `LEN(${at})=0`
  if (when.op === "notEmpty") return `LEN(${at})>0`
  if (!when.a) return undefined
  if (kind === "text") {
    const has = `SEARCH(${quoted(when.a.replace(/[~*?]/g, "~$&"))},${at})` // SEARCH reads * and ? as wildcards
    const side = (fn: string) => `${fn}(${at},${when.a!.length})=${quoted(when.a!)}`
    return { contains: `ISNUMBER(${has})`, notContains: `ISERROR(${has})`, equals: `${at}&""=${quoted(when.a)}`, begins: side("LEFT"), ends: side("RIGHT") }[when.op]
  }
  const numberOf = (raw: string | undefined) => (raw === undefined ? Number.NaN : kind === "date" ? Date.parse(`${raw}T00:00:00Z`) / 86_400_000 + 25_569 : Number(raw))
  const [a, b] = [numberOf(when.a), numberOf(when.b)]
  if (Number.isNaN(a) || (when.op === "between" && Number.isNaN(b))) return undefined
  if (when.op === "between") return `AND(ISNUMBER(${at}),${at}>=${Math.min(a, b)},${at}<=${Math.max(a, b)})`
  if (when.op === "neq") return `NOT(AND(ISNUMBER(${at}),${at}=${a}))`
  const sign = { eq: "=", gt: ">", gte: ">=", lt: "<", lte: "<=", before: "<", after: ">" }[when.op]
  return sign && `AND(ISNUMBER(${at}),${at}${sign}${a})`
}

/** A dropdown's options as Excel writes them in the cell: none when one has a comma or they pass its 255 characters. */
const inlineList = (options: readonly string[] | undefined) => {
  const text = options?.join(",") ?? ""
  return text && text.length <= 255 && !options!.some((o) => o.includes(",")) ? quoted(text) : undefined
}

/** The whole workbook with its look: what Excel opens, and what Google turns into a Google Sheets file. */
export async function exportXlsx(source: Workbook, locale: Locale): Promise<Uint8Array> {
  const { default: Excel } = await import("exceljs") // only an export needs it
  const wb = excelNames(source) // formulas print the tab names, so they follow
  const engine = new Engine(wb)
  const book = new Excel.Workbook()
  const errorOf = (v: { error: string }) => ({ error: (EXCEL_ERRORS.has(v.error) ? v.error : "#VALUE!") as ExcelJS.CellErrorValue["error"] })
  for (const id of wb.tabOrder) {
    const tab = wb.tabs[id]!
    const [rowAt, colAt] = [new Map(tab.rows.map((k, i) => [k, i + 1])), new Map(tab.cols.map((k, i) => [k, i + 1]))]
    const { rows: ySplit = 0, cols: xSplit = 0 } = tab.freeze ?? {}
    const sheet = book.addWorksheet(tab.name, ySplit || xSplit ? { views: [{ state: "frozen", xSplit, ySplit }] } : {})
    const looks = new Map<string, Partial<ExcelJS.Style>>()
    for (const [key, cell] of Object.entries(tab.cells)) {
      const [rowId, colId] = key.split(":") as [string, string]
      const [r, c] = [rowAt.get(rowId), colAt.get(colId)]
      if (r === undefined || c === undefined) continue
      const v = engine.value(id, rowId, colId)
      if (v === null && cell.f === undefined && !cell.s) continue
      const out = sheet.getCell(r, c)
      const shown = isError(v) ? errorOf(v) : v
      out.value = cell.f === undefined ? shown : { formula: excelFormula(toDisplay(cell.f, { wb, tabId: id, locale: "en" })), ...(shown !== null && { result: shown }) }
      if (!cell.s) continue
      if (!looks.has(cell.s)) looks.set(cell.s, lookOf(cell.s, locale))
      out.style = looks.get(cell.s)!
      const kind = parseStyle(cell.s).k
      const list = kind?.startsWith("list:") ? inlineList(tab.lists?.[kind.slice(5)]) : undefined
      if (list) out.dataValidation = { type: "list", allowBlank: true, formulae: [list] }
    }
    for (const rule of Object.values(tab.rules ?? {})) {
      const at = boundsOf(tab, rule.area)
      const formula = at && ruleFormula(rule.when, XLSX.utils.encode_cell({ r: at.r1, c: at.c1 }))
      if (!formula) continue
      const s = parseStyle(rule.s)
      sheet.addConditionalFormatting({
        ref: XLSX.utils.encode_range({ s: { r: at.r1, c: at.c1 }, e: { r: at.r2, c: at.c2 } }),
        rules: [{ type: "expression", priority: rule.n, formulae: [formula], style: { font: fontOf(s), ...(s.fc && { fill: { type: "pattern", pattern: "solid", bgColor: argb(tint(hexOf(s.fc))) } }) } }]
      })
    }
    tab.cols.forEach((k, i) => {
      if (tab.widths?.[k]) sheet.getColumn(i + 1).width = (tab.widths[k] - 5) / 7 // pixels to characters of Calibri 11
      if (tab.hiddenCols?.[k]) sheet.getColumn(i + 1).hidden = true
    })
    tab.rows.forEach((k, i) => {
      if (tab.heights?.[k]) sheet.getRow(i + 1).height = tab.heights[k] * 0.75 // pixels to points
      if (tab.hiddenRows?.[k]) sheet.getRow(i + 1).hidden = true
    })
  }
  return new Uint8Array(await book.xlsx.writeBuffer())
}

// ---- in --------------------------------------------------------------------------------------------------------------

/** The style of an Excel number format. Money keeps its number only, except in reais: a currency here has no symbol of its own. */
function styleOfFormat(z: string): string | undefined {
  const shown = z.split(";")[0]!
  const d = /\.(0+)/.exec(shown)?.[1]?.length ?? 0
  if (z === "@") return styleId({ f: "text" })
  if (XLSX.SSF.is_date(z)) return styleId({ f: "date" })
  if (shown.includes("%")) return styleId({ f: "percent", d })
  if (shown.includes("R$")) return styleId({ f: "currency", d })
  return shown.includes("#,##0") ? styleId({ f: "number", d }) : /^0(\.0+)?$/.test(shown) ? styleId({ d }) : undefined
}

const KNOWN = new Set<string>(FUNCTION_NAMES)
/** The formula as a tree, or null when the engine does not read it or lacks one of its functions (the cell then keeps the value). */
function readable(f: string): Node | null {
  const calls = f.replace(/"(?:[^"]|"")*"/g, "").matchAll(/([A-Z_][A-Z0-9_.]*)\(/gi)
  if ([...calls].some(([, name]) => !KNOWN.has(name!.toUpperCase()))) return null
  try {
    return parseFormula(f, "en")
  } catch (e) {
    if (e instanceof SheetError) return null
    throw e
  }
}

const DEFAULT_ROW = 28 // the grid's own row height: Excel's rows are lower, so only a taller one is kept
const within = (px: number) => Math.round(Math.min(800, Math.max(32, px)))

export const TOO_BIG = `a sheet holds at most ${LIMITS.rows} rows, ${LIMITS.cols} columns and ${LIMITS.tabs} tabs`

/** An xlsx as a workbook, cut at the sheet's limits, or refused past them (`whole`). A formula the engine cannot run, or that gives an error it did not give in Excel, becomes its value. */
export function importXlsx(bytes: Uint8Array, whole = false): Workbook {
  checkZip(bytes)
  const book = XLSX.read(bytes, { type: "array", sheetRows: LIMITS.rows, cellFormula: true, cellNF: true, cellStyles: true, cellHTML: false, cellText: false })
  const past = (sheet: XLSX.WorkSheet) => {
    const ref = (sheet["!fullref"] as string | undefined) ?? sheet["!ref"]
    const end = ref ? XLSX.utils.decode_range(ref).e : { r: 0, c: 0 }
    return end.r >= LIMITS.rows || end.c >= LIMITS.cols
  }
  if (whole && (book.SheetNames.length > LIMITS.tabs || Object.values(book.Sheets).some(past))) throw new SheetError(TOO_BIG)
  const shift = book.Workbook?.WBProps?.date1904 ? 1462 : 0 // old Mac files count days from 1904
  const wb: Workbook = { tabOrder: [], tabs: {} }

  type Read = { at: XLSX.CellAddress; cell: XLSX.CellObject; formula: boolean }
  const read = new Map<string, Read[]>()
  const need = new Map<string, { rows: number; cols: number }>() // by tab name in lower case: what holds its cells and what formulas point at
  const reach = (name: string, r: number, c: number) => {
    const n = need.get(name.toLowerCase())
    if (!n || r >= LIMITS.rows || c >= LIMITS.cols) return
    n.rows = Math.max(n.rows, r + 1)
    n.cols = Math.max(n.cols, c + 1)
  }
  const names = book.SheetNames.slice(0, LIMITS.tabs)
  for (const name of names) need.set(name.toLowerCase(), { rows: 100, cols: 26 })
  for (const name of names) {
    const cells: Read[] = []
    for (const [key, cell] of Object.entries(book.Sheets[name]!) as Array<[string, XLSX.CellObject]>) {
      if (key.startsWith("!")) continue
      const at = XLSX.utils.decode_cell(key)
      if (at.r >= LIMITS.rows || at.c >= LIMITS.cols) continue
      const spread = cell.F !== undefined && cell.F.includes(":") && cell.F.split(":")[0] !== cell.F.split(":")[1] // an array formula over several cells
      const tree = cell.f && !spread ? readable(cell.f) : null
      if (tree) mapNode(tree, (n) => (n.t === "a1" && reach(n.tab ?? name, n.row - 1, n.col - 1), n))
      reach(name, at.r, at.c)
      cells.push({ at, cell, formula: tree !== null })
    }
    read.set(name, cells)
  }

  // Every tab exists before the first formula is stored: one may point at a later tab.
  const made = names.map((name): [Tab, string] => {
    const size = need.get(name.toLowerCase())!
    const tab = makeTab(name, size.rows, size.cols, randomId, wb.tabOrder)
    wb.tabs[tab.id] = tab
    wb.tabOrder.push(tab.id)
    return [tab, name]
  })
  if (!made.length) throw new SheetError("a workbook needs at least one tab")
  const values = new Map<string, () => void>() // for each formula: put its value in its place
  for (const [tab, name] of made) {
    for (const { at, cell, formula } of read.get(name)!) {
      const key = cellKey(tab.rows[at.r]!, tab.cols[at.c]!)
      const z = typeof cell.z === "string" ? cell.z : "General"
      const day = cell.t === "n" && XLSX.SSF.is_date(z)
      const clock = day && !/[yd]/i.test(z) // a time of day has no format here: it comes as the text it showed
      const s = clock ? undefined : styleOfFormat(z)
      const v = cell.t === "e" ? (XLSX.utils.format_cell(cell) || "#VALUE!") : clock ? XLSX.SSF.format(z, cell.v) : day ? Number(cell.v) + shift : ((cell.v ?? null) as string | number | boolean | null)
      const plain = { ...(v !== null && v !== "" ? { v } : {}), ...(s ? { s } : {}) }
      if (formula) {
        tab.cells[key] = { f: toCanonical(cell.f!, { wb, tabId: tab.id, locale: "en" }), ...(s ? { s } : {}) }
        if (cell.t !== "e") values.set(`${tab.id}:${key}`, () => {
          tab.cells[key] = plain
        })
      } else if (Object.keys(plain).length) tab.cells[key] = plain
    }
    layoutFrom(tab, book.Sheets[name]!)
  }
  const engine = new Engine(wb)
  const broken = [...values].filter(([at]) => isError(engine.value(...(at.split(":") as [string, string, string]))))
  for (const [, keepValue] of broken) keepValue()
  return wb
}

function layoutFrom(tab: Tab, sheet: XLSX.WorkSheet) {
  const [widths, heights, hiddenCols, hiddenRows]: [Record<string, number>, Record<string, number>, Record<string, true>, Record<string, true>] = [{}, {}, {}, {}]
  tab.cols.forEach((id, c) => {
    const col = sheet["!cols"]?.[c]
    if (col?.hidden) hiddenCols[id] = true
    else if (col?.width) widths[id] = within(col.width * 7 + 5) // characters of Calibri 11; SheetJS guesses its own pixels
  })
  tab.rows.forEach((id, r) => {
    const row = sheet["!rows"]?.[r]
    if (row?.hidden) hiddenRows[id] = true
    else if (row?.hpt && row.hpt / 0.75 > DEFAULT_ROW) heights[id] = within(row.hpt / 0.75) // points to pixels
  })
  if (Object.keys(widths).length) tab.widths = widths
  if (Object.keys(heights).length) tab.heights = heights
  if (Object.keys(hiddenCols).length && tab.cols.some((id) => !hiddenCols[id])) tab.hiddenCols = hiddenCols
  if (Object.keys(hiddenRows).length && tab.rows.some((id) => !hiddenRows[id])) tab.hiddenRows = hiddenRows
}
