import { toBool } from "../coerce.ts"
import { FormulaError, isError, type Value } from "../../types.ts"
import { cells, fail, isMatrix, need, num, sc, type Arg, type Fn, type LazyFn } from "./helpers.ts"

const bools = (a: Arg[]) => a.flatMap((x) => (isMatrix(x) ? cells(x).filter((v) => v !== null && typeof v !== "string") : [sc(x)])).map(toBool)
const kind = (test: (v: Value) => boolean): Fn => (a) => (need(a, 1), isMatrix(a[0]!) ? fail("#VALUE!") : test(a[0] as Value))

export const LOGIC: Record<string, Fn> = {
  AND: (a) => bools(a).every(Boolean),
  OR: (a) => bools(a).some(Boolean),
  NOT: (a) => (need(a, 1), !toBool(sc(a[0]))),
  TRUE: () => true,
  FALSE: () => false,
  ISBLANK: kind((v) => v === null),
  ISNUMBER: kind((v) => typeof v === "number"),
  ISTEXT: kind((v) => typeof v === "string"),
  N: (a) => (need(a, 1), typeof a[0] === "number" ? a[0] : typeof a[0] === "boolean" ? Number(a[0]) : 0),
  NA: () => fail("#N/A")
}

const thrown = (t: () => Arg): Arg => {
  try { return t() } catch (e) { if (e instanceof FormulaError) return { error: e.code }; throw e }
}

const probe = (test: (v: Value) => boolean): LazyFn => (t) => {
  if (t.length !== 1) fail("#VALUE!")
  const v = thrown(t[0]!)
  return !isMatrix(v) && test(v)
}

export const LAZY: Record<string, LazyFn> = {
  ISERROR: probe(isError),
  ISNA: probe((v) => isError(v) && v.error === "#N/A"),
  IF: (t) => {
    if (t.length < 2 || t.length > 3) fail("#VALUE!")
    return toBool(sc(t[0]!())) ? t[1]!() : t[2] ? t[2]() : false
  },
  IFS: (t) => {
    if (t.length < 2 || t.length % 2) fail("#VALUE!")
    for (let i = 0; i < t.length; i += 2) if (toBool(sc(t[i]!()))) return t[i + 1]!()
    return fail("#N/A")
  },
  IFERROR: (t) => {
    if (t.length !== 2) fail("#VALUE!")
    const v = thrown(t[0]!)
    return isError(v) ? t[1]!() : v
  },
  IFNA: (t) => {
    if (t.length !== 2) fail("#VALUE!")
    const v = thrown(t[0]!)
    return isError(v) && v.error === "#N/A" ? t[1]!() : v
  },
  CHOOSE: (t) => {
    if (t.length < 2) fail("#VALUE!")
    const i = Math.trunc(num(t[0]!()))
    return i >= 1 && i < t.length ? t[i]!() : fail("#VALUE!")
  }
}
