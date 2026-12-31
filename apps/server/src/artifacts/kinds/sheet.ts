// The sheet KindAdapter (spec 044, plan 3.1): the workbook in a Y.Doc, a saved version as lossless JSON, what an agent reads
// (compact, capped), and an agent's ops applied through `sheet-core` (all or nothing). Knows nothing of the room or the DB.
import type { KindOp } from "@zorel/contracts/artifacts"
import { SHEET_LIMITS, type SheetPreview } from "@zorel/contracts/files"
import type { SheetSnapshot } from "@zorel/contracts/sheet"
import {
  a1Of, applyOps, boundsOf, createWorkbook, Engine, findTab, formatCell, fromSnapshot, isError, outline, parseA1Range, parseStyle, styleId, SheetError, toDisplay,
  textRows, toSnapshot, usedRange, valuesOfFile, workbookOfFile, type Area, type Tab, type Workbook
} from "@zorel/sheet-core"
import { Effect } from "effect"
import type * as Y from "yjs"
import { validateAnchor } from "@zorel/comment-core"
import { type Applied, type KindAdapter, OpError, type OutlineQuery } from "./types"
import { LAYOUT_MAPS, readWorkbook, updateOf, versionOf, writeWorkbook } from "@zorel/sheet-core/yjs"

export const SHEET_FORMAT = "zorel-sheet"
const DEFAULT_CHARS = 4000

/** The saved version: the workbook itself (ids, canonical formulas) plus the cached values for anything that only reads. */
export interface SheetFile { readonly format: typeof SHEET_FORMAT; readonly version: 1; readonly workbook: Workbook; readonly values: SheetSnapshot }

/** Same cells in the same order every time, so equal workbooks give equal bytes. */
const stable = (wb: Workbook): Workbook => ({
  tabOrder: wb.tabOrder,
  tabs: Object.fromEntries(wb.tabOrder.map((id) => {
    const t = wb.tabs[id]!
    const sorted = <V,>(o: Record<string, V>) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]!]))
    return [id, { ...t, cells: sorted(t.cells), ...Object.fromEntries(LAYOUT_MAPS.flatMap((map) => (t[map] ? [[map, sorted<unknown>(t[map])]] : []))) }]
  }))
})

export function snapshotBytes(wb: Workbook): Uint8Array {
  const file: SheetFile = { format: SHEET_FORMAT, version: 1, workbook: stable(wb), values: toSnapshot(wb) }
  return new TextEncoder().encode(JSON.stringify(file))
}

/** A saved version back into a workbook; null when the bytes are not one of ours (or are from a newer format). */
export const workbookOfSnapshot = (bytes: Uint8Array): Workbook | null => workbookOfFile(new TextDecoder().decode(bytes))

/** A saved version as the viewers' rows (cached values as text, capped like a file read); null when the bytes are not one of ours. */
export function previewOfSnapshot(bytes: Uint8Array): SheetPreview | null {
  const values = valuesOfFile(new TextDecoder().decode(bytes))
  return values && {
    tabs: values.tabs.slice(0, SHEET_LIMITS.tabs).map((t) => ({
      name: t.name,
      rows: textRows(t, SHEET_LIMITS),
      truncatedRows: t.rows.length > SHEET_LIMITS.rows,
      truncatedCols: t.rows.some((r) => r.length > SHEET_LIMITS.cols)
    })),
    truncatedTabs: values.tabs.length > SHEET_LIMITS.tabs
  }
}

/**
 * A csv or xlsx the server already read for viewing (spec 043) as a new workbook. `semicolons`: the file separates with `;`, as
 * Excel does where the comma is the decimal sign, so one `1.234,56` in it says how all its numbers are written.
 */
export const importedWorkbook = (preview: SheetPreview, semicolons = false): Workbook => {
  const typed = semicolons && preview.tabs.some((t) => t.rows.some((r) => r.some((c) => DECIMAL_COMMA.test(c.trim())))) ? numericComma : numeric
  return fromSnapshot({ tabs: preview.tabs.map((t) => ({ name: t.name || "Sheet", rows: t.rows.map((r) => r.map((c) => (c === "" ? null : typed(c)))) })) })
}

/** The same as the Yjs update of a new sheet. */
export const importedSheet = (preview: SheetPreview): Uint8Array => updateOf(importedWorkbook(preview))

// Only what reads back the same is a number: "007", "+55" and a 20-digit id stay text.
const numeric = (text: string) => (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(text.trim()) && text.replace(/\D/g, "").length <= 15 ? Number(text) : text)
const DECIMAL_COMMA = /^-?(0|[1-9]\d*|[1-9]\d{0,2}(\.\d{3})+),\d+$/
// Beside decimal commas a dot alone ("1.234", "12.345.678") is a thousand or a code, never a decimal: it stays text.
const numericComma = (text: string) => {
  if (!DECIMAL_COMMA.test(text.trim())) return text.includes(".") ? text : numeric(text)
  const n = numeric(text.trim().replaceAll(".", "").replace(",", "."))
  return typeof n === "number" ? n : text
}

const cell = (wb: Workbook, engine: Engine, tab: Tab, r: number, c: number, formulas: boolean): string => {
  const [rowId, colId] = [tab.rows[r]!, tab.cols[c]!]
  const raw = tab.cells[`${rowId}:${colId}`]
  if (!raw) return ""
  const v = raw.f !== undefined ? engine.value(tab.id, rowId, colId) : raw.v ?? null
  const shown = (isError(v) ? v.error : formatCell(v, raw.s, "en")).replace(/\s+/g, " ")
  const { f: _format, d: _decimals, ...rest } = parseStyle(raw.s)
  const looks = styleId(rest) // the format shows in the text; the rest is told compactly
  const text = looks ? `${shown} {${looks}}` : shown
  return formulas && raw.f !== undefined ? `${text} {=${toDisplay(raw.f, { wb, tabId: tab.id, locale: "en" })}}` : text
}

export interface ReadOptions { readonly range?: string; readonly tab?: string; readonly formulas?: boolean; readonly offset?: number; readonly maxChars?: number }

/** The cells of a range as text rows: values as shown, formulas on request. Cut at `maxChars` with the offset to continue. */
export function renderRange(wb: Workbook, o: ReadOptions): string {
  const named = o.range ? parseA1Range(o.range) : undefined
  const tabName = named?.tab ?? o.tab
  const tab = tabName === undefined ? wb.tabs[wb.tabOrder[0]!]! : findTab(wb, tabName)
  if (!tab) throw new SheetError(`unknown tab "${tabName}"`)
  const box = named ?? usedRange(tab)
  if (!box) return `${tab.name}: empty`
  const [r1, r2, c1, c2] = [box.r1, Math.min(box.r2, tab.rows.length - 1), box.c1, Math.min(box.c2, tab.cols.length - 1)]
  const engine = new Engine(wb)
  const cap = o.maxChars ?? DEFAULT_CHARS
  const head = `${tab.name}!${a1Of(r1, c1)}:${a1Of(r2, c2)}`
  const letters = Array.from({ length: c2 - c1 + 1 }, (_, i) => a1Of(0, c1 + i).replace(/\d+$/, ""))
  const lines = [head, `  | ${letters.join(" | ")}`]
  let used = lines.join("\n").length
  for (let r = r1 + (o.offset ?? 0); r <= r2; r++) {
    const line = `${r + 1} | ${Array.from({ length: c2 - c1 + 1 }, (_, i) => cell(wb, engine, tab, r, c1 + i, o.formulas === true)).join(" | ")}`
    if (used + line.length > cap && lines.length > 2) return `${lines.join("\n")}\n(rows ${r + 1}-${r2 + 1} not shown: call again with offset=${r - r1})`
    lines.push(line)
    used += line.length + 1
  }
  return lines.join("\n")
}

/** What a tab has besides cells, in words an op can use: hidden rows and columns, the dropdowns and the rules with their ids. */
function layoutOutline(tab: Tab): string {
  const hidden = [...tab.cols.flatMap((id, c) => (tab.hiddenCols?.[id] ? [a1Of(0, c).replace(/\d+$/, "")] : [])), ...tab.rows.flatMap((id, r) => (tab.hiddenRows?.[id] ? [String(r + 1)] : []))]
  const area = (a: Area) => {
    const b = boundsOf(tab, a)
    return b ? `${a1Of(b.r1, b.c1)}:${a1Of(b.r2, b.c2)}` : "gone"
  }
  return [
    ...(hidden.length ? [`hidden: ${hidden.slice(0, 40).join(", ")}${hidden.length > 40 ? ` and ${hidden.length - 40} more` : ""}`] : []),
    ...(tab.freeze ? [`frozen: ${tab.freeze.rows} rows, ${tab.freeze.cols} cols`] : []),
    ...Object.entries(tab.lists ?? {}).map(([id, options]) => `list ${id}: ${options.join(", ").slice(0, 200)}`),
    ...Object.entries(tab.rules ?? {}).sort(([, x], [, y]) => x.n - y.n).map(([id, r]) => `rule ${id}: ${area(r.area)} ${[r.when.op, r.when.a, r.when.b].filter(Boolean).join(" ")} {${r.s}}`)
  ].map((line) => `\n  ${line}`).join("")
}

/** One line per tab: its size, where the data is and what the first row says; under it, its layout. */
export function tabsOutline(wb: Workbook): string {
  return outline(wb, new Engine(wb))
    .map((t, i) => `- ${t.name}: ${t.rows} rows x ${t.cols} cols, ${t.cells} cells${t.styled ? ` (${t.styled} styled)` : ""}${t.used ? `, data ${t.used}` : ", empty"}${t.header.some(Boolean) ? `, first row: ${t.header.join(" | ")}` : ""}${layoutOutline(wb.tabs[wb.tabOrder[i]!]!)}`)
    .join("\n")
}

const outlineOf = (doc: Y.Doc, q: OutlineQuery): string => {
  const wb = readWorkbook(doc)
  return (q.range ? renderRange(wb, { range: q.range, ...(q.maxChars !== undefined ? { maxChars: q.maxChars } : {}) }) : tabsOutline(wb)).slice(0, q.maxChars ?? DEFAULT_CHARS)
}

function run(doc: Y.Doc, ops: ReadonlyArray<KindOp<"sheet">>, who: Parameters<KindAdapter<"sheet">["apply"]>[2]): Applied {
  const { workbook, errors } = applyOps(readWorkbook(doc), ops)
  writeWorkbook(doc, workbook, who)
  const bad = errors.length ? `; formulas with errors: ${errors.slice(0, 20).map((e) => `${e.cell} ${e.error}`).join(", ")}` : ""
  return { version: versionOf(doc), summary: `${ops.length} change${ops.length === 1 ? "" : "s"} applied${bad}` }
}

/** A write leaves alone the layout a workbook does not carry; a restored version says it has none, so what came later goes. */
const wholeLayout = (wb: Workbook): Workbook => ({
  ...wb,
  tabs: Object.fromEntries(Object.entries(wb.tabs).map(([id, tab]) => [id, { freeze: { rows: 0, cols: 0 }, ...Object.fromEntries(LAYOUT_MAPS.map((map) => [map, {}])), ...tab }]))
})

export const sheetAdapter: KindAdapter<"sheet"> = {
  kind: "sheet",
  validateAnchor: (anchor) => validateAnchor("sheet", anchor),
  empty: () => updateOf(createWorkbook()),
  toSnapshot: (doc) => ({ bytes: snapshotBytes(readWorkbook(doc)), contentType: "application/json" }),
  outline: outlineOf,
  fromSnapshot: (doc, bytes, who) => {
    const wb = workbookOfSnapshot(bytes)
    return wb ? Effect.sync(() => writeWorkbook(doc, wholeLayout(wb), who)) : Effect.fail(new OpError("The saved version could not be read."))
  },
  apply: (doc, ops, who) =>
    Effect.try({
      try: () => run(doc, ops, who),
      catch: (e) => {
        if (e instanceof SheetError) return new OpError(e.message, outlineOf(doc, { maxChars: 1500 }))
        console.error("sheet change not applied:", e)
        return new OpError("The change could not be applied.")
      }
    })
}
