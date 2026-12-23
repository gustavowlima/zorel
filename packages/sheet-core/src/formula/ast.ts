// Formula AST, the printer (canonical or display) and the rewrites (A1 -> ids, shifting, row remap). Pure functions.
import { boolToLocal, errorToLocal, functionToLocal, LOCALES, type Locale } from "../locale"
import type { ErrorCode } from "../types"

export type RefNode = { t: "ref"; tab?: string; row: string; col: string }
export type A1Node = { t: "a1"; tab?: string; row: number; col: number; absRow: boolean; absCol: boolean }
export type Node =
  | { t: "num"; v: number }
  | { t: "str"; v: string }
  | { t: "bool"; v: boolean }
  | { t: "err"; v: ErrorCode }
  | { t: "empty" }
  | { t: "name"; v: string }
  | RefNode
  | A1Node
  | { t: "range"; a: RefNode | A1Node; b: RefNode | A1Node }
  | { t: "paren"; x: Node }
  | { t: "un"; op: "-" | "+"; x: Node }
  | { t: "pct"; x: Node }
  | { t: "bin"; op: string; l: Node; r: Node }
  | { t: "call"; name: string; args: Node[] }

/** Rebuild a node with its children mapped; leaves go through `leaf`, a whole range (its two ends mapped) through `range`. */
export function mapNode(n: Node, leaf: (n: Node) => Node, range: (n: Node) => Node = (x) => x): Node {
  const m = (x: Node) => mapNode(x, leaf, range)
  switch (n.t) {
    case "paren": case "un": case "pct": return { ...n, x: m(n.x) }
    case "bin": return { ...n, l: m(n.l), r: m(n.r) }
    case "call": return { ...n, args: n.args.map(m) }
    case "range": {
      const a = leaf(n.a), b = leaf(n.b)
      return (a.t === "ref" || a.t === "a1") && (b.t === "ref" || b.t === "a1") ? range({ t: "range", a, b }) : { t: "err", v: "#REF!" }
    }
    default: return leaf(n)
  }
}

export type PrintOptions = { locale: Locale; ref: (r: RefNode | A1Node, inRange: boolean) => string }

const printNumber = (v: number, locale: Locale) => String(v).replace(".", LOCALES[locale].decimal)

export function print(n: Node, o: PrintOptions): string {
  const p = (x: Node) => print(x, o)
  switch (n.t) {
    case "num": return printNumber(n.v, o.locale)
    case "str": return `"${n.v.replaceAll('"', '""')}"`
    case "bool": return boolToLocal(n.v, o.locale)
    case "err": return errorToLocal(n.v, o.locale)
    case "empty": return ""
    case "name": return n.v
    case "ref": case "a1": return o.ref(n, false)
    case "range": return `${o.ref(n.a, false)}:${o.ref(n.b, true)}`
    case "paren": return `(${p(n.x)})`
    case "un": return n.op + p(n.x)
    case "pct": return `${p(n.x)}%`
    case "bin": return `${p(n.l)}${n.op}${p(n.r)}`
    case "call": return `${functionToLocal(n.name, o.locale)}(${n.args.map(p).join(LOCALES[o.locale].argSep)})`
  }
}

/** Canonical text: English names, `,`, `.`, refs as `{rowId,colId}` or `{tabId!rowId,colId}`. */
export const printCanonical = (n: Node) =>
  print(n, { locale: "en", ref: (r) => (r.t === "ref" ? `{${r.tab ? `${r.tab}!` : ""}${r.row},${r.col}}` : "#REF!") })
