// Test helpers: a workbook with predictable ids and a one-line formula evaluator.
import type { SheetOp } from "@zorel/contracts/sheet"
import { Engine } from "./formula/engine.ts"
import type { Locale } from "./locale.ts"
import { applyOps } from "./ops.ts"
import { a1Of, createWorkbook, toCanonical } from "./workbook.ts"
import type { CellValue, Value, Workbook } from "./types.ts"

export const seqIds = () => {
  let n = 0
  return () => `i${(n++).toString(36)}`
}

export const NOW = Date.UTC(2026, 11, 6, 12, 0, 0)

/** A1:z = value or "=formula" (English, canonical A1 text). */
export function book(data: Record<string, CellValue> = {}, idGen = seqIds()): Workbook {
  const ops: SheetOp[] = Object.entries(data).map(([range, value]) => ({ op: "set", range, value }))
  return applyOps(createWorkbook({ rows: 30, cols: 12, idGen }), ops, { idGen, now: NOW }).workbook
}

/** Value of the A1 cell `at` (the first tab). */
export function at(wb: Workbook, a1: string, o: { seed?: string } = {}): Value {
  const tab = wb.tabs[wb.tabOrder[0]!]!
  const m = /^([A-Z]+)(\d+)$/.exec(a1)!
  const col = [...m[1]!].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
  return new Engine(wb, { now: NOW, ...o }).value(tab.id, tab.rows[Number(m[2]) - 1]!, tab.cols[col]!)
}

/** Evaluate a formula typed in `locale` in cell L30 of a workbook holding `data` (English input). */
export function calc(formula: string, data: Record<string, CellValue> = {}, locale: Locale = "en", seed = "s"): Value {
  const wb = book(data)
  const tab = wb.tabs[wb.tabOrder[0]!]!
  tab.cells[`${tab.rows[29]!}:${tab.cols[11]!}`] = { f: toCanonical(formula, { wb, tabId: tab.id, locale }) }
  return at(wb, a1Of(29, 11), { seed })
}
