// Tokenizer for both forms: canonical (`{r,c}` refs, English) and typed text (A1 refs, locale separators).
import { errorFromText, LOCALES, type Locale } from "../locale.ts"
import { SyntaxFormulaError, type ErrorCode } from "../types.ts"

export type Token =
  | { k: "num"; v: number }
  | { k: "str"; v: string }
  | { k: "bool"; v: boolean }
  | { k: "err"; v: ErrorCode }
  | { k: "a1"; tab?: string; row: number; col: number; absRow: boolean; absCol: boolean }
  | { k: "id"; tab?: string; row: string; col: string }
  | { k: "name"; v: string }
  | { k: "op"; v: string }
  | { k: "sep" }

const OPS = ["<>", "<=", ">=", "+", "-", "*", "/", "^", "&", "=", "<", ">", "%", ":", "(", ")"]
const IDENT = /[\p{L}_$][\p{L}\p{N}_.$]*/uy
const A1 = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/
const BOOLS: Record<string, boolean> = { TRUE: true, FALSE: false, VERDADEIRO: true, FALSO: false }

/** "A" -> 1, "AA" -> 27 */
export const colNumber = (label: string) => [...label.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)

export function tokenize(src: string, locale: Locale): Token[] {
  const { argSep, decimal } = LOCALES[locale]
  const num = new RegExp(`(?:\\d+(?:\\${decimal}\\d*)?|\\${decimal}\\d+)(?:[eE][+-]?\\d+)?`, "y")
  const out: Token[] = []
  let tab: string | undefined
  let i = 0
  const fail = (what: string): never => {
    throw new SyntaxFormulaError(`${what} at ${i}`)
  }
  const sticky = (re: RegExp) => {
    re.lastIndex = i
    return re.exec(src)?.[0]
  }
  while (i < src.length) {
    const c = src[i]!
    if (/\s/.test(c)) { i++; continue }
    if (tab !== undefined && c !== "{" && !/[\p{L}$]/u.test(c)) fail("reference expected")
    if (c === '"') {
      let s = ""
      i++
      for (;;) {
        if (i >= src.length) fail("unterminated string")
        if (src[i] === '"') {
          if (src[i + 1] === '"') { s += '"'; i += 2; continue }
          i++
          break
        }
        s += src[i++]
      }
      out.push({ k: "str", v: s })
      continue
    }
    if (c === "'") {
      const end = src.indexOf("'", i + 1)
      if (end < 0 || src[end + 1] !== "!") fail("bad tab name")
      tab = src.slice(i + 1, end).replaceAll("''", "'")
      i = end + 2
      continue
    }
    if (c === "{") {
      const end = src.indexOf("}", i)
      if (end < 0) fail("unterminated reference")
      const body = src.slice(i + 1, end)
      const bang = body.indexOf("!")
      const [row, col] = body.slice(bang + 1).split(",")
      if (!row || !col) fail("bad reference")
      out.push({ k: "id", ...(bang >= 0 ? { tab: body.slice(0, bang) } : {}), row: row!, col: col! })
      i = end + 1
      continue
    }
    if (c === "#") {
      const m = /#[\p{L}\p{N}\/!?]+/uy
      const text = sticky(m)
      const code = text ? errorFromText(text) : undefined
      if (!code) fail("unknown error")
      out.push({ k: "err", v: code! })
      i += text!.length
      continue
    }
    const n = c === decimal || /\d/.test(c) ? sticky(num) : undefined
    if (n) {
      out.push({ k: "num", v: Number(n.replace(decimal, ".")) })
      i += n.length
      continue
    }
    if (c === argSep) { out.push({ k: "sep" }); i++; continue }
    const op = OPS.find((o) => src.startsWith(o, i))
    if (op) { out.push({ k: "op", v: op }); i += op.length; continue }
    const id = sticky(IDENT)
    if (!id) fail(`unexpected "${c}"`)
    i += id!.length
    if (src[i] === "!") { tab = id; i++; continue }
    const a1 = src[i] === "(" ? null : A1.exec(id!)
    if (a1) {
      out.push({ k: "a1", ...(tab !== undefined ? { tab } : {}), row: Number(a1[4]), col: colNumber(a1[2]!), absRow: a1[3] === "$", absCol: a1[1] === "$" })
    } else if (tab !== undefined) fail("reference expected")
    else if (id!.toUpperCase() in BOOLS && src[i] !== "(") out.push({ k: "bool", v: BOOLS[id!.toUpperCase()]! })
    else out.push({ k: "name", v: id! })
    tab = undefined
  }
  if (tab !== undefined) fail("reference expected")
  return out
}
