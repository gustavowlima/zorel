import type { Value } from "../../types.ts"
import { matching } from "./math.ts"
import { asMatrix, criterion, fail, need, num, numbers, sc, type Arg, type Fn } from "./helpers.ts"

const nonEmpty = (args: Arg[]) => args.flatMap((a) => (Array.isArray(a) ? a.flat() : [a as Value]))
const sorted = (a: Arg[]) => numbers(a).sort((x, y) => x - y)
const variance = (xs: number[]) => {
  if (xs.length < 2) return fail("#DIV/0!")
  const m = xs.reduce((s, x) => s + x, 0) / xs.length
  return xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1)
}
const pairs = (a: Arg[], from: number): [ReturnType<typeof asMatrix>, ReturnType<typeof criterion>][] => {
  const out: [ReturnType<typeof asMatrix>, ReturnType<typeof criterion>][] = []
  for (let i = from; i < a.length; i += 2) out.push([asMatrix(a[i]), criterion(sc(a[i + 1]))])
  return out
}
const picked = (target: ReturnType<typeof asMatrix>, idx: number[]) => {
  const flat = target.flat()
  return idx.map((i) => flat[i]!).filter((v): v is number => typeof v === "number")
}

export const STATS: Record<string, Fn> = {
  AVERAGE: (a) => {
    const xs = numbers(a)
    return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : fail("#DIV/0!")
  },
  MIN: (a) => Math.min(...(numbers(a).length ? numbers(a) : [0])),
  MAX: (a) => Math.max(...(numbers(a).length ? numbers(a) : [0])),
  COUNT: (a) => nonEmpty(a).filter((v) => typeof v === "number").length,
  COUNTA: (a) => nonEmpty(a).filter((v) => v !== null).length,
  COUNTBLANK: (a) => nonEmpty(a).filter((v) => v === null || v === "").length,
  COUNTIF: (a) => (need(a, 2), matching(asMatrix(a[0]), [[asMatrix(a[0]), criterion(sc(a[1]))]]).length),
  COUNTIFS: (a) => {
    if (a.length < 2 || a.length % 2) fail("#VALUE!")
    return matching(asMatrix(a[0]), pairs(a, 0)).length
  },
  AVERAGEIF: (a) => {
    need(a, 2, 3)
    const crit = asMatrix(a[0])
    const xs = picked(a[2] === undefined ? crit : asMatrix(a[2]), matching(crit, [[crit, criterion(sc(a[1]))]]))
    return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : fail("#DIV/0!")
  },
  MAXIFS: (a) => {
    if (a.length < 3 || a.length % 2 === 0) fail("#VALUE!")
    const t = asMatrix(a[0])
    return Math.max(0, ...picked(t, matching(t, pairs(a, 1))))
  },
  MINIFS: (a) => {
    if (a.length < 3 || a.length % 2 === 0) fail("#VALUE!")
    const t = asMatrix(a[0])
    const xs = picked(t, matching(t, pairs(a, 1)))
    return xs.length ? Math.min(...xs) : 0
  },
  MEDIAN: (a) => {
    const xs = sorted(a)
    if (!xs.length) return fail("#NUM!")
    const m = xs.length >> 1
    return xs.length % 2 ? xs[m]! : (xs[m - 1]! + xs[m]!) / 2
  },
  MODE: (a) => {
    const counts = new Map<number, number>()
    for (const x of numbers(a)) counts.set(x, (counts.get(x) ?? 0) + 1)
    const best = [...counts.entries()].filter(([, c]) => c > 1).sort((p, q) => q[1] - p[1])[0]
    return best ? best[0] : fail("#N/A")
  },
  VAR: (a) => variance(numbers(a)),
  STDEV: (a) => Math.sqrt(variance(numbers(a))),
  LARGE: (a) => {
    need(a, 2)
    const xs = sorted([a[0]!]), k = Math.trunc(num(a[1]))
    return k >= 1 && k <= xs.length ? xs[xs.length - k]! : fail("#NUM!")
  },
  SMALL: (a) => {
    need(a, 2)
    const xs = sorted([a[0]!]), k = Math.trunc(num(a[1]))
    return k >= 1 && k <= xs.length ? xs[k - 1]! : fail("#NUM!")
  },
  RANK: (a) => {
    need(a, 2, 3)
    const n = num(a[0])
    const xs = numbers([a[1]!])
    if (!xs.includes(n)) return fail("#N/A")
    const asc = a[2] !== undefined && num(a[2]) !== 0
    return 1 + xs.filter((x) => (asc ? x < n : x > n)).length
  }
}
