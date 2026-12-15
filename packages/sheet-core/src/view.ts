// The view of a sheet (spec 044, plan section 9): per-person filters and a sort that decide which rows show and in what
// order, without writing to the workbook. Pure functions over a tab and a reader of computed values, so a formula cell
// filters and sorts by its result. Everything dispatches through lookup tables (kinds, conditions, sort ranks).
import type { Engine } from "./formula/engine.ts"
import { formatCell, formatOfStyle, parseInput } from "./format.ts"
import type { Locale } from "./locale.ts"
import { cellKey, isError, type Tab, type Value } from "./types.ts"

export type FilterKind = "text" | "number" | "date"
/** One test on a column: `op` is an id of `CONDITIONS`, `a` and `b` are the operands as typed (ISO text for a date). */
export interface Condition { readonly op: string; readonly a?: string; readonly b?: string }
/** What one column lets through: every condition AND the unchecked values AND (when on) "appears more than once". */
export interface ColumnFilter { readonly conditions: readonly Condition[]; readonly hidden: readonly string[]; readonly duplicates: boolean }
export interface SortSpec { readonly col: string; readonly order: "asc" | "desc" }
export interface SheetView { readonly filters: Readonly<Record<string, ColumnFilter>>; readonly sort: SortSpec | null }

export const EMPTY_VIEW: SheetView = { filters: {}, sort: null }
export const EMPTY_FILTER: ColumnFilter = { conditions: [], hidden: [], duplicates: false }

/** Computed value of a cell by row and column id. */
export type ValueAt = (rowId: string, colId: string) => Value
export const readerOf = (engine: Engine, tab: Tab): ValueAt => (rowId, colId) => {
  const cell = tab.cells[cellKey(rowId, colId)]
  return cell ? (cell.f !== undefined ? engine.value(tab.id, rowId, colId) : (cell.v ?? null)) : null
}

interface Item { readonly value: Value; readonly text: string }
const isBlank = (v: Value) => v === null || v === ""

/** The key that says two cells hold the same value (the checkbox list groups by it); "" is the blank group. */
export function valueKey(v: Value): string {
  if (isBlank(v)) return ""
  if (isError(v)) return `e${v.error}`
  return `${typeof v === "number" ? "n" : typeof v === "boolean" ? "b" : "s"}${v}`
}

// ---- conditions, by column kind -------------------------------------------------------------------------------------

type Operand = string | number
type Test = (item: Item, a: Operand, b: Operand) => boolean
export interface ConditionDef { readonly op: string; /** operands the condition takes */ readonly operands: 0 | 1 | 2 }

const num = (item: Item): number | null => (typeof item.value === "number" ? item.value : null)
const text = (item: Item) => item.text.toLowerCase()
const compare = (f: (x: number, a: number, b: number) => boolean): Test => (item, a, b) => {
  const x = num(item)
  return x !== null && f(x, a as number, b as number)
}
const EMPTY: Test = (item) => isBlank(item.value)
const FILLED: Test = (item) => !isBlank(item.value)

/** The tests of each kind. An op that a kind does not have is ignored, so a column that changes kind never hides rows by a stale test. */
const TESTS: Readonly<Record<FilterKind, Readonly<Record<string, Test>>>> = {
  text: {
    contains: (i, a) => text(i).includes(a as string),
    notContains: (i, a) => !text(i).includes(a as string),
    equals: (i, a) => text(i) === a,
    begins: (i, a) => text(i).startsWith(a as string),
    ends: (i, a) => text(i).endsWith(a as string),
    empty: EMPTY,
    notEmpty: FILLED
  },
  number: {
    eq: compare((x, a) => x === a),
    neq: (i, a) => num(i) !== a,
    gt: compare((x, a) => x > a),
    gte: compare((x, a) => x >= a),
    lt: compare((x, a) => x < a),
    lte: compare((x, a) => x <= a),
    between: compare((x, a, b) => x >= Math.min(a, b) && x <= Math.max(a, b)),
    empty: EMPTY,
    notEmpty: FILLED
  },
  date: {
    before: compare((x, a) => x < a),
    after: compare((x, a) => x > a),
    between: compare((x, a, b) => x >= Math.min(a, b) && x <= Math.max(a, b)),
    empty: EMPTY,
    notEmpty: FILLED
  }
}

/** The conditions a person can add, by column kind (the menu lists these in order). */
export const CONDITIONS: Readonly<Record<FilterKind, readonly ConditionDef[]>> = {
  text: [{ op: "contains", operands: 1 }, { op: "notContains", operands: 1 }, { op: "equals", operands: 1 }, { op: "begins", operands: 1 }, { op: "ends", operands: 1 }, { op: "empty", operands: 0 }, { op: "notEmpty", operands: 0 }],
  number: [{ op: "eq", operands: 1 }, { op: "neq", operands: 1 }, { op: "gt", operands: 1 }, { op: "gte", operands: 1 }, { op: "lt", operands: 1 }, { op: "lte", operands: 1 }, { op: "between", operands: 2 }],
  date: [{ op: "before", operands: 1 }, { op: "after", operands: 1 }, { op: "between", operands: 2 }, { op: "empty", operands: 0 }]
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/
/** The operand typed for a condition, read for its kind; null while it is not complete (an incomplete condition lets everything through). */
const OPERANDS: Readonly<Record<FilterKind, (raw: string | undefined, locale: Locale) => Operand | null>> = {
  text: (raw) => (raw ? raw.toLowerCase() : null),
  number: (raw, locale) => {
    const typed = raw === undefined ? null : parseInput(raw, locale)
    return typed && "value" in typed && typeof typed.value === "number" ? typed.value : null
  },
  date: (raw) => {
    const m = raw ? ISO.exec(raw) : null
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000 + 25_569 : null
  }
}

/** Does `item` pass `cond` in a column of `kind`? Unknown or incomplete conditions pass. */
export function passes(cond: Condition, item: Item, kind: FilterKind, locale: Locale): boolean {
  const def = CONDITIONS[kind].find((d) => d.op === cond.op)
  const test = TESTS[kind][cond.op]
  if (!def || !test) return true
  const read = OPERANDS[kind]
  const [a, b] = [read(cond.a, locale), read(cond.b, locale)]
  if ((def.operands >= 1 && a === null) || (def.operands === 2 && b === null)) return true
  return test(item, a ?? "", b ?? "")
}

// ---- columns ---------------------------------------------------------------------------------------------------------

const itemOf = (tab: Tab, r: number, colId: string, read: ValueAt, locale: Locale): Item => {
  const value = read(tab.rows[r]!, colId)
  return { value, text: isBlank(value) ? "" : formatCell(value, tab.cells[cellKey(tab.rows[r]!, colId)]?.s, locale) }
}

/** What a column holds: dates when most filled cells are formatted as dates, numbers when most are numbers, else text. */
export function columnKind(tab: Tab, colId: string, read: ValueAt, from = 0): FilterKind {
  let [filled, numbers, dates] = [0, 0, 0]
  for (let r = from; r < tab.rows.length; r++) {
    const rowId = tab.rows[r]!
    const v = read(rowId, colId)
    if (isBlank(v)) continue
    filled++
    if (typeof v === "number") {
      numbers++
      if (formatOfStyle(tab.cells[cellKey(rowId, colId)]?.s) === "date") dates++
    }
  }
  return filled > 0 && dates * 2 > filled ? "date" : filled > 0 && numbers * 2 > filled ? "number" : "text"
}

export interface Distinct { readonly key: string; readonly label: string; readonly count: number; readonly value: Value }

/** Rank of a value's type in a sort: numbers, then booleans, text, errors. Blanks are handled apart (always last). */
const RANK = (v: Value): number => (isError(v) ? 3 : typeof v === "number" ? 0 : typeof v === "boolean" ? 1 : 2)
const COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })

/** Ascending order of two non-blank values: numbers by size, text by a natural, accent-insensitive collation. */
export function compareValues(a: Value, b: Value): number {
  const [ra, rb] = [RANK(a), RANK(b)]
  if (ra !== rb) return ra - rb
  if (typeof a === "number" && typeof b === "number") return a - b
  return COLLATOR.compare(String(isError(a) ? a.error : a), String(isError(b) ? b.error : b))
}

/** The distinct values of a column with how many rows hold each, sorted by value, blanks last. */
export function distinctValues(tab: Tab, colId: string, read: ValueAt, locale: Locale, from = 0): Distinct[] {
  const groups = new Map<string, { label: string; count: number; value: Value }>()
  for (let r = from; r < tab.rows.length; r++) {
    const item = itemOf(tab, r, colId, read, locale)
    const key = valueKey(item.value)
    const group = groups.get(key)
    if (group) group.count++
    else groups.set(key, { label: item.text, count: 1, value: item.value })
  }
  return [...groups].map(([key, g]) => ({ key, ...g })).sort((x, y) => (x.key === "" ? 1 : y.key === "" ? -1 : compareValues(x.value, y.value)))
}

/** The rows a "duplicate values" suggestion would keep: how many rows hold a non-blank value that appears more than once. */
export const duplicateRows = (values: readonly Distinct[]): number => values.reduce((n, d) => (d.key !== "" && d.count > 1 ? n + d.count : n), 0)

/** How many columns are filtered (the chip on the tabs bar). */
export const filterCount = (view: SheetView): number => Object.values(view.filters).filter(isActiveFilter).length
export const isActiveFilter = (f: ColumnFilter): boolean => f.conditions.length > 0 || f.hidden.length > 0 || f.duplicates
export const isActiveView = (view: SheetView): boolean => filterCount(view) > 0 || view.sort !== null

// ---- the pipeline ------------------------------------------------------------------------------------------------------

/**
 * The rows to show, as indexes into `tab.rows` in display order, or null when the view changes nothing (the grid then
 * draws the sheet as it is). The first `keep` rows (the frozen ones) are never hidden or moved. Filters are ANDed across
 * columns; the sort is stable, numbers numerically, blanks last in both directions.
 */
export function visibleRows(tab: Tab, read: ValueAt, view: SheetView, locale: Locale, keep = 0): number[] | null {
  const active = Object.entries(view.filters).filter(([colId, f]) => isActiveFilter(f) && tab.cols.includes(colId))
  const sort = view.sort && tab.cols.includes(view.sort.col) ? view.sort : null
  if (active.length === 0 && !sort) return null
  const total = tab.rows.length
  const tests = active.map(([colId, f]) => {
    const kind = f.conditions.length ? columnKind(tab, colId, read, keep) : "text"
    const hidden = new Set(f.hidden)
    const counts = f.duplicates ? new Map(distinctValues(tab, colId, read, locale, keep).map((d) => [d.key, d.count])) : null
    return (r: number) => {
      const item = itemOf(tab, r, colId, read, locale)
      const key = valueKey(item.value)
      return !hidden.has(key) && (!counts || (key !== "" && (counts.get(key) ?? 0) > 1)) && f.conditions.every((c) => passes(c, item, kind, locale))
    }
  })
  const head = Array.from({ length: Math.min(keep, total) }, (_, r) => r)
  const rest: number[] = []
  for (let r = head.length; r < total; r++) if (tests.every((t) => t(r))) rest.push(r)
  if (sort) {
    const sign = sort.order === "asc" ? 1 : -1
    const values = new Map(rest.map((r) => [r, read(tab.rows[r]!, sort.col)]))
    rest.sort((x, y) => {
      const [a, b] = [values.get(x)!, values.get(y)!]
      if (isBlank(a) || isBlank(b)) return isBlank(a) === isBlank(b) ? x - y : isBlank(a) ? 1 : -1
      return sign * compareValues(a, b) || x - y
    })
  }
  return [...head, ...rest]
}
