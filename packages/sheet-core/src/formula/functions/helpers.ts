// Shared helpers of the function table: argument kinds, flattening, criteria.
import { compare, toNum, toStr } from "../coerce.ts"
import { FormulaError, isError, type Value } from "../../types.ts"

export type Matrix = Value[][]
export type Arg = Value | Matrix
export type FnCtx = { now: number; rand: () => number }
export type Fn = (args: Arg[], ctx: FnCtx) => Arg
/** Lazy functions get thunks so only the chosen branch is evaluated. */
export type LazyFn = (args: (() => Arg)[], ctx: FnCtx) => Arg

export const isMatrix = (a: Arg): a is Matrix => Array.isArray(a)
export const fail = (code: ConstructorParameters<typeof FormulaError>[0]): never => {
  throw new FormulaError(code)
}

/** One scalar; a range here is an error; an error value propagates. */
export function sc(a: Arg | undefined): Value {
  if (a === undefined) return fail("#VALUE!")
  if (isMatrix(a)) return fail("#VALUE!")
  if (isError(a)) return fail(a.error)
  return a
}
export const num = (a: Arg | undefined) => toNum(sc(a))
export const str = (a: Arg | undefined) => toStr(sc(a))
export const optNum = (a: Arg | undefined, dflt: number) => (a === undefined ? dflt : num(a))
export const need = (args: Arg[], min: number, max = min) => {
  if (args.length < min || args.length > max) fail("#VALUE!")
}
export const asMatrix = (a: Arg | undefined): Matrix => (a === undefined ? fail("#VALUE!") : isMatrix(a) ? a : [[sc(a)]])
/** Every cell of a range (errors propagate) or the one scalar. */
export const cells = (a: Arg): Value[] => asMatrix(a).flat().map((v) => (isError(v) ? fail(v.error) : v))

/** Numbers of the arguments: in ranges only numbers count; typed arguments are coerced. */
export function numbers(args: Arg[]): number[] {
  const out: number[] = []
  for (const a of args) {
    if (isMatrix(a)) for (const v of cells(a)) { if (typeof v === "number") out.push(v) }
    else out.push(toNum(sc(a)))
  }
  return out
}

const OPERATORS = ["<>", "<=", ">=", "=", "<", ">"] as const
const wildcard = (p: string) => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, "i")

/** The predicate of COUNTIF-style criteria: ">5", "<>x", "a*", 3. */
export function criterion(c: Value): (v: Value) => boolean {
  if (isError(c)) return fail(c.error)
  let op = "="
  let operand: Value = c
  if (typeof c === "string") {
    const found = OPERATORS.find((o) => c.startsWith(o))
    if (found) { op = found; operand = c.slice(found.length) }
    const asNumber = typeof operand === "string" && operand.trim() !== "" ? Number(operand) : NaN
    if (Number.isFinite(asNumber)) operand = asNumber
    else if (operand === "TRUE" || operand === "FALSE") operand = operand === "TRUE"
  }
  const text = typeof operand === "string" && /[*?]/.test(operand) ? wildcard(operand) : undefined
  return (v) => {
    if (isError(v)) return false
    if (text) return typeof v === "string" && text.test(v) === (op !== "<>")
    if (operand === "") return op === "<>" ? v !== null && v !== "" : v === null || v === ""
    if (typeof operand === "number" ? typeof v !== "number" : typeof v !== typeof operand) return op === "<>"
    const d = compare(v, operand)
    return { "=": d === 0, "<>": d !== 0, "<": d < 0, ">": d > 0, "<=": d <= 0, ">=": d >= 0 }[op]!
  }
}

export const looseEq = (a: Value, b: Value) => !isError(a) && !isError(b) && typeof a === typeof b && compare(a, b) === 0

/** Excel-style rounding: half away from zero, no float noise. */
export function roundTo(n: number, digits: number, mode: "half" | "up" | "down" = "half"): number {
  const k = 10 ** digits
  const x = Math.abs(n) * k
  const r = mode === "half" ? Math.round(Number(x.toPrecision(15))) : mode === "up" ? Math.ceil(Number(x.toPrecision(15))) : Math.floor(Number(x.toPrecision(15)))
  return (Math.sign(n) * r) / k
}
