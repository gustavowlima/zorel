// Workbook model (spec 044, plan section 9). One workbook per artifact: tabs hold ordered row/col ids and a sparse cell
// map keyed `rowId:colId`. Formulas are stored canonical (English names, `,`, id refs); values are never stored.
export type CellValue = string | number | boolean | null
/** v = typed value, f = canonical formula (no leading "="), s = style id (see format.ts). */
export type Cell = { v?: CellValue; f?: string; s?: string }
/** Layout that belongs to the sheet, not to a person: `widths` (px by col id, absent = default) and `freeze` (leading rows and cols that stay in view). */
export type Freeze = { rows: number; cols: number }
export type Tab = { id: string; name: string; rows: string[]; cols: string[]; cells: Record<string, Cell>; widths?: Record<string, number>; freeze?: Freeze }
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
