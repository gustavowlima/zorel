import { compare } from "../coerce.ts"
import { isError, type Value } from "../../types.ts"
import { asMatrix, criterion, fail, looseEq, need, num, optNum, sc, type Arg, type Fn, type Matrix } from "./helpers.ts"

const truthy = (a: Arg | undefined, dflt: boolean) => (a === undefined ? dflt : sc(a) !== false && sc(a) !== 0)

/** Index of the match in `keys`: mode 0 exact (wildcards for text), -1 / 1 nearest below / above (1 expects ascending). */
function locate(key: Value, keys: Value[], mode: number): number {
  if (mode === 0) {
    const test = typeof key === "string" && /[*?]/.test(key) ? criterion(key) : (v: Value) => looseEq(v, key)
    return keys.findIndex(test)
  }
  let best = -1
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]!
    if (isError(k) || k === null || typeof k !== typeof key) continue
    const d = compare(k, key)
    if (mode === 1 ? d <= 0 : d >= 0) {
      if (best < 0 || (mode === 1 ? compare(k, keys[best]!) >= 0 : compare(k, keys[best]!) <= 0)) best = i
    }
  }
  return best
}
const column = (m: Matrix, c: number) => m.map((r) => r[c] ?? null)
const cellAt = (m: Matrix, r: number, c: number): Value => (m[r]?.[c] === undefined ? fail("#REF!") : m[r]![c]!)

const vh = (vertical: boolean): Fn => (a) => {
  need(a, 3, 4)
  const t = asMatrix(a[1])
  const idx = Math.trunc(num(a[2]))
  const keys = vertical ? column(t, 0) : (t[0] ?? [])
  if (idx < 1 || idx > (vertical ? (t[0]?.length ?? 0) : t.length)) return fail("#REF!")
  const i = locate(sc(a[0]), keys, truthy(a[3], true) ? 1 : 0)
  if (i < 0) return fail("#N/A")
  return vertical ? cellAt(t, i, idx - 1) : cellAt(t, idx - 1, i)
}

export const LOOKUP: Record<string, Fn> = {
  VLOOKUP: vh(true),
  HLOOKUP: vh(false),
  XLOOKUP: (a) => {
    need(a, 3, 5)
    const [look, ret] = [asMatrix(a[1]), asMatrix(a[2])]
    const vertical = look.length > 1 || look[0]?.length === 1
    const i = locate(sc(a[0]), vertical ? column(look, 0) : (look[0] ?? []), optNum(a[4], 0))
    if (i < 0) return a[3] !== undefined ? sc(a[3]) : fail("#N/A")
    return vertical ? cellAt(ret, i, 0) : cellAt(ret, 0, i)
  },
  INDEX: (a) => {
    need(a, 2, 3)
    const m = asMatrix(a[0])
    const [r, c] = [Math.trunc(num(a[1])), a[2] === undefined ? undefined : Math.trunc(num(a[2]))]
    if (c === undefined) return m.length === 1 ? cellAt(m, 0, r - 1) : cellAt(m, r - 1, 0)
    return r < 1 || c < 1 ? fail("#VALUE!") : cellAt(m, r - 1, c - 1)
  },
  MATCH: (a) => {
    need(a, 2, 3)
    const m = asMatrix(a[1])
    const i = locate(sc(a[0]), m.flat(), optNum(a[2], 1))
    return i < 0 ? fail("#N/A") : i + 1
  },
  ROWS: (a) => (need(a, 1), asMatrix(a[0]).length),
  COLUMNS: (a) => (need(a, 1), asMatrix(a[0])[0]?.length ?? 0)
}
