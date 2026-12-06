import { numText, NUMERIC, toNum } from "../coerce.ts"
import { cells, fail, isMatrix, need, num, optNum, sc, str, type Fn } from "./helpers.ts"
import { formatSerial } from "./date.ts"

const join = (parts: string[], sep = "") => parts.join(sep)
const flatStr = (a: Parameters<Fn>[0]) => a.flatMap((x) => (isMatrix(x) ? cells(x) : [sc(x)])).map((v) => (v === null ? "" : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : typeof v === "number" ? numText(v) : (v as string)))
const count = (a: Parameters<Fn>[0], i: number, dflt = 1) => {
  const n = Math.trunc(optNum(a[i], dflt))
  return n < 0 ? fail("#VALUE!") : n
}
const find = (insensitive: boolean): Fn => (a) => {
  need(a, 2, 3)
  const [needle, hay, from] = [str(a[0]), str(a[1]), Math.trunc(optNum(a[2], 1))]
  if (from < 1) return fail("#VALUE!")
  const i = insensitive ? hay.toLowerCase().indexOf(needle.toLowerCase(), from - 1) : hay.indexOf(needle, from - 1)
  return i < 0 ? fail("#VALUE!") : i + 1
}

/** TEXT patterns, always rendered with English separators so every client agrees (a locale-aware TEXT would not). */
export function formatPattern(n: number, pattern: string): string {
  if (/[ymd]/i.test(pattern)) return formatSerial(n, pattern)
  const pct = pattern.includes("%")
  const decimals = (pattern.split(".")[1] ?? "").replace(/[^0#]/g, "").length
  const value = pct ? n * 100 : n
  const body = Math.abs(value).toFixed(decimals)
  const [int, frac] = body.split(".")
  const grouped = pattern.includes(",") ? int!.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : int!
  return `${value < 0 ? "-" : ""}${grouped}${frac ? `.${frac}` : ""}${pct ? "%" : ""}`
}

export const TEXTFN: Record<string, Fn> = {
  CONCAT: (a) => join(flatStr(a)),
  CONCATENATE: (a) => join(flatStr(a)),
  TEXTJOIN: (a) => {
    if (a.length < 3) return fail("#VALUE!")
    const ignoreEmpty = sc(a[1]) === true
    return join(flatStr(a.slice(2)).filter((s) => !ignoreEmpty || s !== ""), str(a[0]))
  },
  LEFT: (a) => (need(a, 1, 2), str(a[0]).slice(0, count(a, 1))),
  RIGHT: (a) => {
    need(a, 1, 2)
    const s = str(a[0]), n = count(a, 1)
    return n === 0 ? "" : s.slice(-n)
  },
  MID: (a) => {
    need(a, 3)
    const start = Math.trunc(num(a[1])), n = count(a, 2)
    return start < 1 ? fail("#VALUE!") : str(a[0]).slice(start - 1, start - 1 + n)
  },
  LEN: (a) => (need(a, 1), [...str(a[0])].length),
  UPPER: (a) => (need(a, 1), str(a[0]).toUpperCase()),
  LOWER: (a) => (need(a, 1), str(a[0]).toLowerCase()),
  PROPER: (a) => (need(a, 1), str(a[0]).toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (_, p: string, c: string) => p + c.toUpperCase())),
  TRIM: (a) => (need(a, 1), str(a[0]).trim().replace(/\s+/g, " ")),
  SUBSTITUTE: (a) => {
    need(a, 3, 4)
    const [s, from, to] = [str(a[0]), str(a[1]), str(a[2])]
    if (from === "") return s
    if (a[3] === undefined) return s.split(from).join(to)
    let n = Math.trunc(num(a[3]))
    return s.replace(new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), (m) => (--n === 0 ? to : m))
  },
  REPLACE: (a) => {
    need(a, 4)
    const [s, start, len] = [str(a[0]), Math.trunc(num(a[1])), Math.trunc(num(a[2]))]
    return start < 1 || len < 0 ? fail("#VALUE!") : s.slice(0, start - 1) + str(a[3]) + s.slice(start - 1 + len)
  },
  FIND: find(false),
  SEARCH: find(true),
  REPT: (a) => {
    need(a, 2)
    const n = count(a, 1)
    return n * str(a[0]).length > 32_000 ? fail("#VALUE!") : str(a[0]).repeat(n)
  },
  TEXT: (a) => (need(a, 2), formatPattern(num(a[0]), str(a[1]))),
  VALUE: (a) => {
    need(a, 1)
    const v = sc(a[0])
    return typeof v === "string" ? (NUMERIC.test(v) ? Number(v) : fail("#VALUE!")) : toNum(v)
  },
  EXACT: (a) => (need(a, 2), str(a[0]) === str(a[1])),
  CHAR: (a) => {
    need(a, 1)
    const n = Math.trunc(num(a[0]))
    return n < 1 || n > 1_114_111 ? fail("#VALUE!") : String.fromCodePoint(n)
  },
  CODE: (a) => (need(a, 1), str(a[0]) === "" ? fail("#VALUE!") : str(a[0]).codePointAt(0)!)
}
