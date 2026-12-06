// Type coercion (blank = 0 or "" by context), text rendering of numbers and the cross-type ordering.
import { FormulaError, isError, type Value } from "../types.ts"

export const NUMERIC = /^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i

/** 15 significant digits, no float noise (0.1+0.2 -> "0.3"). */
export const numText = (n: number) => String(Number(n.toPrecision(15)))

export function toNum(v: Value): number {
  if (isError(v)) throw new FormulaError(v.error)
  if (v === null) return 0
  if (typeof v === "number") return v
  if (typeof v === "boolean") return v ? 1 : 0
  if (NUMERIC.test(v)) return Number(v)
  throw new FormulaError("#VALUE!")
}

export function toStr(v: Value): string {
  if (isError(v)) throw new FormulaError(v.error)
  if (v === null) return ""
  if (typeof v === "number") return numText(v)
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE"
  return v
}

export function toBool(v: Value): boolean {
  if (isError(v)) throw new FormulaError(v.error)
  if (v === null) return false
  if (typeof v === "boolean") return v
  if (typeof v === "number") return v !== 0
  const s = v.toUpperCase()
  if (s === "TRUE") return true
  if (s === "FALSE") return false
  throw new FormulaError("#VALUE!")
}

const RANK = (v: Value) => (typeof v === "number" ? 0 : typeof v === "string" ? 1 : 2)

/** Spreadsheet ordering: numbers < text (case-insensitive) < booleans; blank equals 0 and "". */
export function compare(a: Value, b: Value): number {
  if (isError(a)) throw new FormulaError(a.error)
  if (isError(b)) throw new FormulaError(b.error)
  if (a === null) a = typeof b === "string" ? "" : typeof b === "boolean" ? false : 0
  if (b === null) b = typeof a === "string" ? "" : typeof a === "boolean" ? false : 0
  if (RANK(a) !== RANK(b)) return RANK(a) - RANK(b)
  if (typeof a === "string") {
    const [x, y] = [a.toLowerCase(), (b as string).toLowerCase()]
    return x < y ? -1 : x > y ? 1 : 0
  }
  return Number(a) - Number(b)
}
