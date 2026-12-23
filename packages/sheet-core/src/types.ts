// Workbook model (spec 044, plan section 9). One workbook per artifact: tabs hold ordered row/col ids and a sparse cell
// map keyed `rowId:colId`. Formulas are stored canonical (English names, `,`, id refs); values are never stored.
import type { Condition } from "./view"

export type CellValue = string | number | boolean | null
/** v = typed value, f = canonical formula (no leading "="), s = style id (see format.ts). */
export type Cell = { v?: CellValue; f?: string; s?: string }
export type Freeze = { rows: number; cols: number }
export type Axis = "rows" | "cols"
/** A block of cells by the ids of its first and last row and column, so it follows inserts. An axis left out is all of it (a rule on whole columns). */
export type Area = { rows?: [string, string]; cols?: [string, string] }
/** Conditional formatting: cells of `area` that pass `when` also get the style `s`. `n` is the order: where two rules set the same field, the lowest wins. */
export type Rule = { n: number; area: Area; when: Condition; s: string }
/** What a tab has besides its cells, each a map by id that belongs to the sheet and not to a person: sizes in px (absent = default),
 *  hidden rows and columns, the options of dropdown cells (a cell's style names its list) and the conditional formatting rules. */
export type Layout = {
  widths?: Record<string, number>
  heights?: Record<string, number>
  hiddenRows?: Record<string, true>
  hiddenCols?: Record<string, true>
  lists?: Record<string, string[]>
  rules?: Record<string, Rule>
}
/** `freeze`: the leading rows and cols that stay in view. */
export type Tab = { id: string; name: string; rows: string[]; cols: string[]; cells: Record<string, Cell>; freeze?: Freeze } & Layout
export type Workbook = { tabOrder: string[]; tabs: Record<string, Tab> }

export const ERROR_CODES = ["#REF!", "#DIV/0!", "#VALUE!", "#NAME?", "#N/A", "#CALC!", "#NUM!"] as const
export type ErrorCode = (typeof ERROR_CODES)[number]
export type ErrorValue = { readonly error: ErrorCode }
/** A computed value: a cell value or an error value. */
export type Value = CellValue | ErrorValue

export const err = (error: ErrorCode): ErrorValue => ({ error })
export const isError = (v: unknown): v is ErrorValue => typeof v === "object" && v !== null && "error" in v

/** Constants, revisit after use (plan section 9). */
export const LIMITS = {
  tabs: 50,
  rows: 20_000,
  cols: 500,
  cells: 300_000,
  formulaLength: 8_000,
  formulaDepth: 64,
  rangeCells: 300_000,
  steps: 2_000_000,
  chainDepth: 1_500
} as const

export const cellKey = (rowId: string, colId: string) => `${rowId}:${colId}`

/** A bad request on a workbook (limits, unknown tab, bad range, bad formula). The message is safe to show. */
export class SheetError extends Error {}
/** Thrown inside the evaluator and turned into an error value at the cell. */
export class FormulaError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code)
  }
}
/** A formula text that does not parse. */
export class SyntaxFormulaError extends SheetError {}
