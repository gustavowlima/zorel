// Parser: precedence climbing. comparison < & < + - < * / < ^ (left) < unary < % < primary (ranges, calls).
import { functionToCanonical } from "../locale"
import { LIMITS, SyntaxFormulaError } from "../types"
import type { A1Node, Node, RefNode } from "./ast"
import { tokenize, type Token } from "./tokenizer"
import type { Locale } from "../locale"

const LEVELS: string[][] = [["=", "<>", "<", ">", "<=", ">="], ["&"], ["+", "-"], ["*", "/"], ["^"]]

/** Parse a formula (a leading "=" is allowed). Throws SyntaxFormulaError. */
export function parseFormula(text: string, locale: Locale): Node {
  const src = text.startsWith("=") ? text.slice(1) : text
  if (src.length > LIMITS.formulaLength) throw new SyntaxFormulaError("formula too long")
  const toks = tokenize(src, locale)
  let pos = 0
  let depth = 0
  const peek = () => toks[pos]
  const isOp = (t: Token | undefined, v?: string): t is Extract<Token, { k: "op" }> => t?.k === "op" && (v === undefined || t.v === v)
  const expect = (v: string) => {
    if (!isOp(peek(), v)) throw new SyntaxFormulaError(`"${v}" expected`)
    pos++
  }
  const nest = <T>(f: () => T): T => {
    if (++depth > LIMITS.formulaDepth) throw new SyntaxFormulaError("formula too deeply nested")
    try { return f() } finally { depth-- }
  }

  const binary = (level: number): Node => {
    if (level === LEVELS.length) return unary()
    let l = binary(level + 1)
    for (let t = peek(); isOp(t) && LEVELS[level]!.includes(t.v); t = peek()) {
      pos++
      l = { t: "bin", op: t.v, l, r: binary(level + 1) }
    }
    return l
  }
  const unary = (): Node => {
    const t = peek()
    if (isOp(t, "-") || isOp(t, "+")) { pos++; return { t: "un", op: t.v as "-" | "+", x: nest(unary) } }
    let x = primary()
    while (isOp(peek(), "%")) { pos++; x = { t: "pct", x } }
    return x
  }
  const ref = (t: Token): RefNode | A1Node | undefined =>
    t.k === "a1" ? { t: "a1", ...(t.tab !== undefined ? { tab: t.tab } : {}), row: t.row, col: t.col, absRow: t.absRow, absCol: t.absCol }
      : t.k === "id" ? { t: "ref", ...(t.tab !== undefined ? { tab: t.tab } : {}), row: t.row, col: t.col } : undefined
  const args = (): Node[] => {
    const list: Node[] = []
    if (isOp(peek(), ")")) { pos++; return list }
    for (;;) {
      const t = peek()
      list.push(t?.k === "sep" || isOp(t, ")") ? { t: "empty" } : nest(() => binary(0)))
      const next = toks[pos++]
      if (isOp(next, ")")) return list
      if (next?.k !== "sep") throw new SyntaxFormulaError("separator or ) expected")
    }
  }
  const primary = (): Node => {
    const t = toks[pos++]
    if (!t) throw new SyntaxFormulaError("unexpected end")
    switch (t.k) {
      case "num": return { t: "num", v: t.v }
      case "str": return { t: "str", v: t.v }
      case "bool": return { t: "bool", v: t.v }
      case "err": return { t: "err", v: t.v }
      case "a1": case "id": {
        const a = ref(t)!
        if (!isOp(peek(), ":")) return a
        pos++
        const b = toks[pos++]
        const rb = b && ref(b)
        if (!rb) throw new SyntaxFormulaError("range end expected")
        return { t: "range", a, b: a.tab !== undefined && rb.tab === undefined ? { ...rb, tab: a.tab } : rb } // the end is on the tab the start names
      }
      case "name":
        if (isOp(peek(), "(")) { pos++; return { t: "call", name: functionToCanonical(t.v), args: nest(args) } }
        return { t: "name", v: t.v }
      case "op":
        if (t.v === "(") { const x = nest(() => binary(0)); expect(")"); return { t: "paren", x } }
        throw new SyntaxFormulaError(`unexpected "${t.v}"`)
      case "sep": throw new SyntaxFormulaError("unexpected separator")
    }
  }
  const node = binary(0)
  if (pos < toks.length) throw new SyntaxFormulaError("unexpected text after the formula")
  return node
}
