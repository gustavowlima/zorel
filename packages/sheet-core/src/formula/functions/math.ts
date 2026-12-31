import { isError } from "../../types"
import { asMatrix, criterion, fail, need, num, numbers, optNum, roundTo, type Fn } from "./helpers"

const finite = (n: number) => (Number.isFinite(n) ? n : fail("#NUM!"))

/** Cells of `range` whose paired criteria ranges all match; shared by the *IFS family. */
export function matching(range: Matrix2D, pairs: [Matrix2D, ReturnType<typeof criterion>][]): number[] {
  const flat = range.flat()
  const keep: number[] = []
  const flats = pairs.map(([r]) => r.flat())
  for (let i = 0; i < flat.length; i++) {
    if (pairs.every(([, test], p) => i < flats[p]!.length && test(flats[p]![i]!))) keep.push(i)
  }
  return keep
}
type Matrix2D = ReturnType<typeof asMatrix>

const sumIf: Fn = (a) => {
  need(a, 2, 3)
  const test = criterion(a[1] as never)
  const crit = asMatrix(a[0])
  const target = a[2] === undefined ? crit : asMatrix(a[2])
  const flat = target.flat()
  return matching(target, [[crit, test]]).reduce((s, i) => {
    const v = flat[i]
    return typeof v === "number" ? s + v : isError(v) ? fail(v.error) : s
  }, 0)
}
const sumIfs: Fn = (a) => {
  if (a.length < 3 || a.length % 2 === 0) fail("#VALUE!")
  const target = asMatrix(a[0])
  const pairs: [Matrix2D, ReturnType<typeof criterion>][] = []
  for (let i = 1; i < a.length; i += 2) pairs.push([asMatrix(a[i]), criterion(a[i + 1] as never)])
  const flat = target.flat()
  return matching(target, pairs).reduce((s, i) => (typeof flat[i] === "number" ? s + (flat[i] as number) : s), 0)
}

export const MATH: Record<string, Fn> = {
  SUM: (a) => numbers(a).reduce((s, n) => s + n, 0),
  PRODUCT: (a) => numbers(a).reduce((s, n) => s * n, 1),
  ABS: (a) => (need(a, 1), Math.abs(num(a[0]))),
  ROUND: (a) => (need(a, 1, 2), roundTo(num(a[0]), optNum(a[1], 0))),
  ROUNDUP: (a) => (need(a, 1, 2), roundTo(num(a[0]), optNum(a[1], 0), "up")),
  ROUNDDOWN: (a) => (need(a, 1, 2), roundTo(num(a[0]), optNum(a[1], 0), "down")),
  TRUNC: (a) => (need(a, 1, 2), roundTo(num(a[0]), optNum(a[1], 0), "down")),
  INT: (a) => (need(a, 1), Math.floor(num(a[0]))),
  MOD: (a) => {
    need(a, 2)
    const [n, d] = [num(a[0]), num(a[1])]
    return d === 0 ? fail("#DIV/0!") : n - d * Math.floor(n / d)
  },
  POWER: (a) => (need(a, 2), finite(num(a[0]) ** num(a[1]))),
  SQRT: (a) => (need(a, 1), num(a[0]) < 0 ? fail("#NUM!") : Math.sqrt(num(a[0]))),
  CEILING: (a) => {
    need(a, 1, 2)
    const s = optNum(a[1], 1)
    return s === 0 ? 0 : Math.ceil(num(a[0]) / s) * s
  },
  FLOOR: (a) => {
    need(a, 1, 2)
    const s = optNum(a[1], 1)
    return s === 0 ? fail("#DIV/0!") : Math.floor(num(a[0]) / s) * s
  },
  SIGN: (a) => (need(a, 1), Math.sign(num(a[0]))),
  EXP: (a) => (need(a, 1), finite(Math.exp(num(a[0])))),
  LN: (a) => (need(a, 1), num(a[0]) <= 0 ? fail("#NUM!") : Math.log(num(a[0]))),
  LOG: (a) => (need(a, 1, 2), num(a[0]) <= 0 ? fail("#NUM!") : Math.log(num(a[0])) / Math.log(optNum(a[1], 10))),
  LOG10: (a) => (need(a, 1), num(a[0]) <= 0 ? fail("#NUM!") : Math.log10(num(a[0]))),
  PI: (a) => (need(a, 0), Math.PI),
  SUMPRODUCT: (a) => {
    const ms = a.map((x) => asMatrix(x).flat())
    if (!ms.length || ms.some((m) => m.length !== ms[0]!.length)) return fail("#VALUE!")
    return ms[0]!.reduce<number>((s, _, i) => s + ms.reduce((p, m) => p * (typeof m[i] === "number" ? (m[i] as number) : 0), 1), 0)
  },
  RAND: (a, ctx) => (need(a, 0), ctx.rand()),
  RANDBETWEEN: (a, ctx) => {
    need(a, 2)
    const [lo, hi] = [Math.ceil(num(a[0])), Math.floor(num(a[1]))]
    return hi < lo ? fail("#NUM!") : lo + Math.floor(ctx.rand() * (hi - lo + 1))
  },
  SUMIF: sumIf,
  SUMIFS: sumIfs
}
