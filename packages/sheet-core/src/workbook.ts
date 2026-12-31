// Workbook construction, A1 <-> ids, and the formula text pipeline (typed text <-> canonical <-> display).
import { mapNode, print, printCanonical, type A1Node, type Node, type RefNode } from "./formula/ast"
import { parseFormula } from "./formula/parser"
import { colNumber } from "./formula/tokenizer"
import { errorToLocal, type Locale } from "./locale"
import { LIMITS, SheetError, type Tab, type Workbook } from "./types"

export type IdGen = () => string
export const randomId: IdGen = () => Math.random().toString(36).slice(2, 8).padEnd(4, "0")

/** A generator of ids that are unique among `taken` and among its own earlier results. */
export function uniqueIds(taken: Iterable<string>, gen: IdGen = randomId): IdGen {
  const set = new Set(taken)
  return () => {
    for (let i = 0; i < 1000; i++) {
      const id = gen()
      if (!set.has(id)) return set.add(id) && id
    }
    throw new SheetError("could not generate an id")
  }
}

/** One id unique among `taken`. */
export const freshId = (taken: Iterable<string>, gen: IdGen = randomId): string => uniqueIds(taken, gen)()

/** 0 -> "A", 26 -> "AA" */
export function colLabel(index: number): string {
  let n = index + 1
  let s = ""
  while (n > 0) {
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

export function makeTab(name: string, rows: number, cols: number, gen: IdGen = randomId, takenTabIds: Iterable<string> = []): Tab {
  const id = freshId(takenTabIds, gen)
  const ids = (n: number) => {
    const next = uniqueIds([], gen)
    return Array.from({ length: n }, next)
  }
  return { id, name, rows: ids(rows), cols: ids(cols), cells: {} }
}

export function createWorkbook(o: { name?: string; rows?: number; cols?: number; idGen?: IdGen } = {}): Workbook {
  const tab = makeTab(o.name ?? "Sheet1", o.rows ?? 100, o.cols ?? 26, o.idGen)
  return { tabOrder: [tab.id], tabs: { [tab.id]: tab } }
}

export const findTab = (wb: Workbook, name: string): Tab | undefined =>
  wb.tabOrder.map((id) => wb.tabs[id]!).find((t) => t.name.toLowerCase() === name.toLowerCase())

export type A1Range = { tab?: string; r1: number; c1: number; r2: number; c2: number }
const CELL = /^\$?([A-Za-z]{1,3})\$?(\d+)$/

/** "A1", "A1:B9", "Tab!A1:B9", "'My Tab'!A1" -> 0-based, normalised so r1<=r2 and c1<=c2. */
export function parseA1Range(text: string): A1Range {
  let body = text.trim()
  let tab: string | undefined
  const bang = body.lastIndexOf("!")
  if (bang >= 0) {
    tab = body.slice(0, bang)
    if (tab.startsWith("'") && tab.endsWith("'")) tab = tab.slice(1, -1).replaceAll("''", "'")
    body = body.slice(bang + 1)
  }
  const [a, b = a] = body.split(":")
  const ca = CELL.exec(a ?? ""), cb = CELL.exec(b ?? "")
  if (!ca || !cb) throw new SheetError(`bad range "${text}"`)
  const [ra, rb] = [Number(ca[2]) - 1, Number(cb[2]) - 1]
  const [cA, cB] = [colNumber(ca[1]!) - 1, colNumber(cb[1]!) - 1]
  if (Math.min(ra, rb) < 0) throw new SheetError(`bad range "${text}"`)
  return { ...(tab !== undefined ? { tab } : {}), r1: Math.min(ra, rb), c1: Math.min(cA, cB), r2: Math.max(ra, rb), c2: Math.max(cA, cB) }
}

export const a1Of = (row: number, col: number) => `${colLabel(col)}${row + 1}`
const quoteTab = (name: string) => (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(name) ? name : `'${name.replaceAll("'", "''")}'`)

export type FormulaContext = { wb: Workbook; tabId: string; locale: Locale }

/** Typed formula text -> canonical (stored) form. `shift` moves relative A1 refs (fill handle). Throws SheetError. */
export function toCanonical(text: string, ctx: FormulaContext, shift: { rows: number; cols: number } = { rows: 0, cols: 0 }): string {
  const { wb, tabId } = ctx
  const resolve = (n: Node): Node => {
    if (n.t !== "a1") return n
    const tab = n.tab === undefined ? wb.tabs[tabId] : findTab(wb, n.tab)
    const row = n.row - 1 + (n.absRow ? 0 : shift.rows), col = n.col - 1 + (n.absCol ? 0 : shift.cols)
    const rowId = tab?.rows[row], colId = tab?.cols[col]
    if (!tab || row < 0 || col < 0 || !rowId || !colId) return { t: "err", v: "#REF!" }
    return { t: "ref", ...(n.tab !== undefined && tab.id !== tabId ? { tab: tab.id } : {}), row: rowId, col: colId }
  }
  return printCanonical(mapNode(parseFormula(text, ctx.locale), resolve))
}

const positions = new WeakMap<readonly string[], Map<string, number>>()
/** `ids.indexOf(id)` for a caller that asks for every cell: the list is walked once, and again only after it changed. */
export function positionOf(ids: readonly string[], id: string): number {
  const known = positions.get(ids)?.get(id)
  if (known !== undefined && ids[known] === id) return known
  const at = ids.indexOf(id)
  if (at >= 0) positions.set(ids, new Map(ids.map((x, i) => [x, i])))
  return at
}

/** Canonical -> text for a person: A1 refs, locale names and separators. Deleted rows and cols show #REF!. */
export function toDisplay(f: string, ctx: FormulaContext): string {
  const { wb, tabId, locale } = ctx
  const where = (r: RefNode | A1Node) => {
    if (r.t !== "ref") return undefined
    const tab = wb.tabs[r.tab ?? tabId]
    const row = tab ? positionOf(tab.rows, r.row) : -1, col = tab ? positionOf(tab.cols, r.col) : -1
    return tab && row >= 0 && col >= 0 ? { tab, row, col } : undefined
  }
  return print(parseFormula(f, "en"), {
    locale,
    ref: (r, inRange) => {
      const w = where(r)
      if (!w) return errorToLocal("#REF!", locale)
      const prefix = w.tab.id !== tabId && !inRange ? `${quoteTab(w.tab.name)}!` : ""
      return prefix + a1Of(w.row, w.col)
    }
  })
}

/** Guard used by ops: the workbook counts stay inside LIMITS. */
export function checkLimits(wb: Workbook) {
  if (wb.tabOrder.length > LIMITS.tabs) throw new SheetError(`at most ${LIMITS.tabs} tabs`)
  let cells = 0
  for (const t of Object.values(wb.tabs)) {
    if (t.rows.length > LIMITS.rows) throw new SheetError(`at most ${LIMITS.rows} rows`)
    if (t.cols.length > LIMITS.cols) throw new SheetError(`at most ${LIMITS.cols} columns`)
    cells += Object.keys(t.cells).length
  }
  if (cells > LIMITS.cells) throw new SheetError(`at most ${LIMITS.cells} cells`)
}
