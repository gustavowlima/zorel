// The workbook the editor works on: a plain copy of the room's Y.Doc kept in step with it (every change, ours or a remote
// one, comes back through the observer), the formula engine over it, and the edits a person can make. The doc is the only
// source of truth; nothing here keeps state the doc does not have.
import { locale } from "@zorel/i18n"
import {
  applyOps, boolToLocal, cellKey, Engine, extendSeries, formatCell, formatValue, isError, LIMITS, parseInput, parseStyle, patchStyle, SheetError, toCanonical, toDisplay, withBorders,
  ruleStyler, styleId, type BorderKind, type Cell, type Format, type Freeze, type Locale, type Style, type StylePatch, type Tab, type Value, type Workbook
} from "@zorel/sheet-core"
import { LAYOUT_MAPS, layoutOf } from "@zorel/sheet-core/yjs"
import * as Y from "yjs"
import { LOCAL, isLayoutKey, orderOf, readWorkbook, tabsOf, writeCells, writeFreeze, writeWidth, writeWorkbook } from "./live-doc"

export type SheetOps = Parameters<typeof applyOps>[1]
type Edges = Parameters<typeof withBorders>[2]
export interface Rect { readonly r1: number; readonly c1: number; readonly r2: number; readonly c2: number }
/** What the grid draws for a cell: the text as shown and how to align and colour it. */
export interface CellView { readonly text: string; readonly kind: "text" | "number" | "error"; /** the style it is drawn with, when it has one: its own and what the rules add */ readonly s?: string; /** a checkbox cell with nothing but a yes or no in it */ readonly checked?: boolean; /** a dropdown cell */ readonly list?: true }

/** The colours options take in turn: the palette without gray, neighbours far apart. */
const OPTION_COLORS = ["blue", "purple", "teal", "orange", "pink", "green", "yellow", "red"] as const satisfies readonly Style["fc"][]

const inside = (rect: Rect, r: number, c: number) => r >= rect.r1 && r <= rect.r2 && c >= rect.c1 && c <= rect.c2

export class SheetModel {
  wb: Workbook
  engine: Engine
  /** Bumps on every change to the workbook: the React hook reads it. */
  revision = 0
  private readonly listeners = new Set<() => void>()
  /** The tabs' conditional formatting, made ready once per revision. */
  private stylers = new Map<string, ReturnType<typeof ruleStyler>>()
  private readonly undoer: Y.UndoManager
  private readonly stop: () => void

  constructor(readonly doc: Y.Doc, private readonly language: () => Locale = locale) {
    this.wb = readWorkbook(doc)
    this.engine = new Engine(this.wb, { now: Date.now() })
    const observer = (events: ReadonlyArray<Y.YEvent<Y.AbstractType<unknown>>>) => this.observe(events)
    const tabs = tabsOf(doc), order = orderOf(doc)
    tabs.observeDeep(observer)
    order.observeDeep(observer)
    this.undoer = new Y.UndoManager([tabs, order], { trackedOrigins: new Set([LOCAL]), captureTimeout: 0 })
    this.stop = () => {
      tabs.unobserveDeep(observer)
      order.unobserveDeep(observer)
      this.undoer.destroy()
    }
  }

  destroy() {
    this.stop()
    this.listeners.clear()
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  getRevision = () => this.revision

  /** A change to cells is patched in place (and the engine told); anything else reloads the workbook. */
  private observe(events: ReadonlyArray<Y.YEvent<Y.AbstractType<unknown>>>) {
    const onlyCells = events.every((e) => e.path.length === 2 && e.path[1] === "cells" && this.wb.tabs[String(e.path[0])])
    if (onlyCells) {
      for (const e of events) {
        const tab = this.wb.tabs[String(e.path[0])]!
        const cells = e.target as Y.Map<Cell>
        for (const key of e.keys.keys()) {
          const cell = cells.get(key)
          if (cell) tab.cells[key] = cell
          else delete tab.cells[key]
          const [rowId, colId] = key.split(":") as [string, string]
          this.engine.touch(tab.id, rowId, colId)
        }
      }
    } else if (events.every((e) => e.path.length === 1 && this.wb.tabs[String(e.path[0])] && [...e.keys.keys()].every(isLayoutKey))) {
      // Layout changes no cell, so the engine and the rest of the workbook stay as they are.
      for (const e of events) {
        const tab = this.wb.tabs[String(e.path[0])]!
        for (const key of [...LAYOUT_MAPS, "freeze"] as const) delete tab[key]
        Object.assign(tab, layoutOf(e.target as Y.Map<unknown>))
      }
    } else {
      this.wb = readWorkbook(this.doc)
      this.engine = new Engine(this.wb, { now: Date.now() })
    }
    this.stylers.clear()
    this.revision++
    for (const l of [...this.listeners]) l()
  }

  tab(id: string): Tab | undefined {
    return this.wb.tabs[id]
  }
  /** The tab to show: `id` when it still exists, else the first. */
  tabOrFirst(id: string | null): Tab {
    return (id ? this.wb.tabs[id] : undefined) ?? this.wb.tabs[this.wb.tabOrder[0]!]!
  }

  cellAt(tab: Tab, r: number, c: number): Cell | undefined {
    const [rowId, colId] = [tab.rows[r], tab.cols[c]]
    return rowId && colId ? tab.cells[cellKey(rowId, colId)] : undefined
  }

  view(tab: Tab, r: number, c: number): CellView | null {
    const cell = this.cellAt(tab, r, c)
    const styler = this.stylerOf(tab)
    if (!cell && !styler) return null
    const v = cell?.f !== undefined ? this.engine.value(tab.id, tab.rows[r]!, tab.cols[c]!) : (cell?.v ?? null)
    const { k } = parseStyle(cell?.s)
    const list = k?.startsWith("list:") === true
    const s = list && v !== null ? this.optionLook(tab, r, c, v) : styler ? styler(r, c, cell?.s, v) : cell?.s
    if (v === null && s === undefined) return null // a fill or a border shows on an empty cell
    return {
      text: v === null ? "" : formatCell(v, cell?.s, this.language()),
      kind: isError(v) ? "error" : typeof v === "number" ? "number" : "text",
      ...(s !== undefined ? { s } : {}),
      ...(k === "check" && (v === null || typeof v === "boolean") ? { checked: v === true } : {}),
      ...(list ? { list: true as const } : {})
    }
  }

  /** The style a dropdown cell has with this value: its own and the rules', with a colour by the option's place in the list when they give none. */
  optionLook(tab: Tab, r: number, c: number, value: Value): string | undefined {
    const own = this.cellAt(tab, r, c)?.s
    const s = this.stylerOf(tab)?.(r, c, own, value) ?? own
    const place = parseStyle(s).fc ? -1 : (this.optionsAt(tab, r, c)?.indexOf(String(value)) ?? -1)
    return place < 0 ? s : patchStyle(s, { fc: OPTION_COLORS[place % OPTION_COLORS.length]! })
  }

  private stylerOf(tab: Tab) {
    if (!this.stylers.has(tab.id)) this.stylers.set(tab.id, ruleStyler(tab, this.language()))
    return this.stylers.get(tab.id)!
  }

  /** The options of a dropdown cell, or null when it is not one. A cell pasted from another tab uses the list of that tab. */
  optionsAt(tab: Tab, r: number, c: number): readonly string[] | null {
    const id = this.styleAt(tab, r, c).k?.match(/^list:(.+)$/)?.[1]
    if (!id) return null
    return tab.lists?.[id] ?? Object.values(this.wb.tabs).find((t) => t.lists?.[id])?.lists?.[id] ?? null
  }

  /** Check or uncheck the checkbox cells of a range; one that computes its value stays. */
  setChecked(tab: Tab, rect: Rect, on: boolean) {
    const out: Array<[string, Cell | null]> = []
    for (let r = rect.r1; r <= rect.r2; r++)
      for (let c = rect.c1; c <= rect.c2; c++) {
        const cell = this.cellAt(tab, r, c)
        if (cell?.f === undefined && this.view(tab, r, c)?.checked !== undefined) out.push(this.entry(tab, r, c, { ...cell, v: on }))
      }
    writeCells(this.doc, tab.id, out)
  }

  /** What a person edits: "=" + the formula in their language, or the value as they would type it. */
  raw(tab: Tab, r: number, c: number): string {
    const cell = this.cellAt(tab, r, c)
    if (!cell) return ""
    if (cell.f !== undefined) return `=${toDisplay(cell.f, { wb: this.wb, tabId: tab.id, locale: this.language() })}`
    const v = cell.v
    if (v === undefined || v === null) return ""
    return typeof v === "boolean" ? boolToLocal(v, this.language()) : typeof v === "number" ? formatValue(v, "general", this.language()) : this.asText(v)
  }

  /** A text that typing would read as something else (a number, a formula, a leading apostrophe) gets the apostrophe back. */
  private asText(v: string): string {
    const typed = parseInput(v, this.language())
    return "value" in typed && typed.value === v ? v : `'${v}`
  }

  isEmpty(tab: Tab, r: number, c: number): boolean {
    const cell = this.cellAt(tab, r, c)
    return !cell || (cell.f === undefined && (cell.v === undefined || cell.v === null || cell.v === ""))
  }

  /** The cell a typed text makes (style kept), or an error when the formula does not parse. */
  private cellOf(tab: Tab, r: number, c: number, text: string, shift = { rows: 0, cols: 0 }): Cell | "invalid" {
    const typed = parseInput(text, this.language())
    const s = this.cellAt(tab, r, c)?.s
    const next: Cell = s !== undefined ? { s } : {}
    if ("formula" in typed) {
      try {
        next.f = toCanonical(typed.formula, { wb: this.wb, tabId: tab.id, locale: this.language() }, shift)
      } catch (e) {
        if (e instanceof SheetError) return "invalid"
        throw e
      }
    } else if (typed.value !== null) next.v = typed.value
    return next
  }

  private keyOf = (tab: Tab, r: number, c: number) => cellKey(tab.rows[r]!, tab.cols[c]!)
  private entry = (tab: Tab, r: number, c: number, cell: Cell): [string, Cell | null] => [this.keyOf(tab, r, c), cell.f === undefined && cell.v === undefined && cell.s === undefined ? null : cell]

  /** A person typed `text` into a cell. False when it is a formula that does not parse (nothing is written). */
  setText(tab: Tab, r: number, c: number, text: string): boolean {
    if (text === this.raw(tab, r, c)) return true
    const cell = this.cellOf(tab, r, c, text)
    if (cell === "invalid") return false
    writeCells(this.doc, tab.id, [this.entry(tab, r, c, cell)])
    return true
  }

  clear(tab: Tab, rect: Rect) {
    const out: Array<[string, Cell | null]> = []
    for (let r = rect.r1; r <= rect.r2; r++)
      for (let c = rect.c1; c <= rect.c2; c++) {
        const cell = this.cellAt(tab, r, c)
        if (cell) out.push(this.entry(tab, r, c, cell.s !== undefined ? { s: cell.s } : {}))
      }
    writeCells(this.doc, tab.id, out)
  }

  /** The style of a cell as a record (empty when it has none). */
  styleAt(tab: Tab, r: number, c: number): Style {
    return parseStyle(this.cellAt(tab, r, c)?.s)
  }

  /** One write, so one undo step: `next` gives each cell's new style id from its old one and its place in the range. */
  private restyle(tab: Tab, rect: Rect, next: (id: string | undefined, at: Edges) => string | undefined) {
    const out: Array<[string, Cell | null]> = []
    for (let r = rect.r1; r <= rect.r2; r++)
      for (let c = rect.c1; c <= rect.c2; c++) {
        const { s: old, ...rest } = this.cellAt(tab, r, c) ?? {}
        const s = next(old, { first: { r: r === rect.r1, c: c === rect.c1 }, last: { r: r === rect.r2, c: c === rect.c2 } })
        if (s !== old) out.push(this.entry(tab, r, c, s !== undefined ? { ...rest, s } : rest))
      }
    writeCells(this.doc, tab.id, out)
  }

  /** `patch` on every cell of the range; `borders` adds edges computed against the range (a patch and borders may come together). */
  setStyle(tab: Tab, rect: Rect, patch: StylePatch, borders?: BorderKind) {
    this.restyle(tab, rect, (id, at) => {
      const s = patchStyle(id, patch)
      return borders ? withBorders(s, borders, at) : s
    })
  }

  clearStyle(tab: Tab, rect: Rect) {
    this.restyle(tab, rect, (id) => styleId(parseStyle(id).k ? { k: parseStyle(id).k! } : {})) // a checkbox or a dropdown is what the cell is, not how it looks
  }

  setFormat(tab: Tab, rect: Rect, format: Format) {
    this.setStyle(tab, rect, { f: format === "general" ? null : format })
  }

  /** The style ids of a range, row by row (what an in-app paste carries). */
  stylesOf(tab: Tab, rect: Rect): Array<Array<string | undefined>> {
    return Array.from({ length: rect.r2 - rect.r1 + 1 }, (_, dr) => Array.from({ length: rect.c2 - rect.c1 + 1 }, (_, dc) => this.cellAt(tab, rect.r1 + dr, rect.c1 + dc)?.s))
  }

  /** Every column goes back to the default width. */
  resetWidths(tab: Tab) {
    for (const colId of Object.keys(tab.widths ?? {})) writeWidth(this.doc, tab.id, colId, null)
  }

  /**
   * The fill handle (and Ctrl+D / Ctrl+R): the cells of `from` repeat over `to`; relative references move with the cell.
   * A line of two or more plain numbers in a constant step continues as a series (1, 2 -> 3, 4, 5) when the fill goes
   * along that line; everything else repeats.
   */
  fill(tab: Tab, from: Rect, to: Rect) {
    const [h, w] = [from.r2 - from.r1 + 1, from.c2 - from.c1 + 1]
    const mod = (n: number, m: number) => ((n % m) + m) % m
    const series = this.series(tab, from, to)
    const out: Array<[string, Cell | null]> = []
    for (let r = to.r1; r <= to.r2; r++)
      for (let c = to.c1; c <= to.c2; c++) {
        if (inside(from, r, c)) continue
        const [sr, sc] = [from.r1 + mod(r - from.r1, h), from.c1 + mod(c - from.c1, w)]
        const source = this.cellAt(tab, sr, sc)
        if (!source) {
          if (this.cellAt(tab, r, c)) out.push(this.entry(tab, r, c, {}))
          continue
        }
        const n = series.get(`${r}:${c}`)
        let next: Cell = n !== undefined ? { v: n, ...(source.s !== undefined ? { s: source.s } : {}) } : { ...source }
        if (n === undefined && source.f !== undefined) {
          const moved = this.cellOf(tab, r, c, this.raw(tab, sr, sc), { rows: r - sr, cols: c - sc })
          if (moved === "invalid") continue
          next = { ...moved, ...(source.s !== undefined ? { s: source.s } : {}) }
        }
        out.push(this.entry(tab, r, c, next))
      }
    writeCells(this.doc, tab.id, out)
  }

  /** The numbers a fill writes as a series, by "r:c". Empty unless `to` grows `from` along one axis. */
  private series(tab: Tab, from: Rect, to: Rect): Map<string, number> {
    const out = new Map<string, number>()
    const [down, up, right, left] = [to.r2 > from.r2, to.r1 < from.r1, to.c2 > from.c2, to.c1 < from.c1]
    const vertical = (down || up) && !right && !left
    if (!vertical && !((right || left) && !down && !up)) return out
    const back = vertical ? up : left
    const lines = vertical ? from.c2 - from.c1 + 1 : from.r2 - from.r1 + 1
    for (let i = 0; i < lines; i++) {
      const [len, at] = vertical ? [from.r2 - from.r1 + 1, (k: number) => this.cellAt(tab, from.r1 + k, from.c1 + i)] : [from.c2 - from.c1 + 1, (k: number) => this.cellAt(tab, from.r1 + i, from.c1 + k)]
      const cells = Array.from({ length: len }, (_, k) => at(k))
      if (cells.some((cell) => !cell || cell.f !== undefined)) continue
      const count = vertical ? (back ? from.r1 - to.r1 : to.r2 - from.r2) : back ? from.c1 - to.c1 : to.c2 - from.c2
      const next = extendSeries(cells.map((cell) => cell!.v), count, back)
      next?.forEach((n, k) => {
        const [r, c] = vertical ? [back ? from.r1 - 1 - k : from.r2 + 1 + k, from.c1 + i] : [from.r1 + i, back ? from.c1 - 1 - k : from.c2 + 1 + k]
        out.set(`${r}:${c}`, n)
      })
    }
    return out
  }

  /** A column's width in px (`null` = the default). */
  setWidth(tab: Tab, c: number, px: number | null) {
    const colId = tab.cols[c]
    if (colId) writeWidth(this.doc, tab.id, colId, px)
  }

  setFreeze(tab: Tab, freeze: Freeze) {
    writeFreeze(this.doc, tab.id, freeze)
  }

  /** Tab-separated values as shown (what a spreadsheet or a text editor takes). */
  copyText(tab: Tab, rect: Rect): string {
    const lines: string[] = []
    for (let r = rect.r1; r <= rect.r2; r++) {
      const cols: string[] = []
      for (let c = rect.c1; c <= rect.c2; c++) cols.push(this.view(tab, r, c)?.text ?? "")
      lines.push(cols.join("\t"))
    }
    return lines.join("\n")
  }

  /** Tab-separated text typed from (r, c): numbers and formulas are read as if typed. The sheet grows to hold it, up to its limits. */
  paste(tab: Tab, r0: number, c0: number, text: string, styles?: ReadonlyArray<ReadonlyArray<string | undefined>>): Rect | null {
    const grid = gridOf(text)
    const out: Array<[string, Cell | null]> = []
    let [r2, c2] = [r0, c0]
    this.doc.transact(() => {
      // One undo step covers the growth and the cells.
      const [rows, cols] = [Math.min(LIMITS.rows, r0 + grid.length), Math.min(LIMITS.cols, c0 + Math.max(0, ...grid.map((row) => row.length)))]
      const ops: SheetOps = [
        ...(rows > tab.rows.length ? [{ op: "insert_rows" as const, tab: tab.name, at: tab.rows.length + 1, count: rows - tab.rows.length }] : []),
        ...(cols > tab.cols.length ? [{ op: "insert_cols" as const, tab: tab.name, at: tab.cols.length + 1, count: cols - tab.cols.length }] : [])
      ]
      if (ops.length) {
        const problem = this.structure(ops)
        if (!problem) this.wb = readWorkbook(this.doc) // observers only run when the transaction ends
      }
      const grown = this.tab(tab.id) ?? tab
      grid.forEach((row, dr) => {
        row.forEach((value, dc) => {
          const [r, c] = [r0 + dr, c0 + dc]
          if (r >= grown.rows.length || c >= grown.cols.length) return
          const cell = this.cellOf(grown, r, c, value)
          const typed = cell === "invalid" ? { v: value } : cell
          // Copied inside the app: the styles come along (a plain-text paste keeps what the target cell had).
          const { s: _kept, ...bare } = typed
          const carried = styles?.[dr]?.[dc]
          out.push(this.entry(grown, r, c, styles ? (carried !== undefined ? { ...bare, s: carried } : bare) : typed))
          ;[r2, c2] = [Math.max(r2, r), Math.max(c2, c)]
        })
      })
      if (out.length) writeCells(this.doc, tab.id, out)
    }, LOCAL)
    return out.length ? { r1: r0, c1: c0, r2, c2 } : null
  }

  /** Structural changes (rows, columns, tabs, sort) go through sheet-core, all or nothing. Returns an error text or null. */
  structure(ops: SheetOps): string | null {
    try {
      writeWorkbook(this.doc, applyOps(this.wb, ops).workbook)
      return null
    } catch (e) {
      if (e instanceof SheetError) return e.message
      throw e
    }
  }

  undo = () => void this.undoer.undo()
  redo = () => void this.undoer.redo()
  canUndo = () => this.undoer.undoStack.length > 0
  canRedo = () => this.undoer.redoStack.length > 0
}

/** The rows of tab-separated text, each split in cells. */
export const gridOf = (text: string) => text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n").map((line) => line.split("\t"))

export { inside }
