// Cell formats and typed input. A style id is looked up by prefix, so later styles (bold, colour) extend the table.
import { numText } from "./formula/coerce.ts"
import { formatSerial } from "./formula/functions/date.ts"
import { boolToLocal, errorToLocal, LOCALES, type Locale } from "./locale.ts"
import { isError, type CellValue, type Value } from "./types.ts"

import { FORMATS, type Format } from "./format-names.ts"
import { parseStyle, styleId } from "./style.ts"

export { FORMATS, type Format }

const CURRENCY: Record<Locale, (s: string) => string> = { en: (s) => `$${s}`, "pt-BR": (s) => `R$ ${s}` }
const DATE_PATTERN: Record<Locale, string> = { en: "yyyy-mm-dd", "pt-BR": "dd/mm/yyyy" }

/** The style id of a bare number format (no format: no style). */
export const styleOfFormat = (f: Format): string | undefined => styleId(f === "general" ? {} : { f })
export const formatOfStyle = (s: string | undefined): Format => parseStyle(s).f ?? "general"
export const decimalsOfStyle = (s: string | undefined): number | undefined => parseStyle(s).d

const group = (n: number, decimals: number, locale: Locale) => {
  const { decimal, thousands } = LOCALES[locale]
  const [int, frac] = Math.abs(n).toFixed(decimals).split(".")
  return `${n < 0 ? "-" : ""}${int!.replace(/\B(?=(\d{3})+(?!\d))/g, thousands)}${frac ? decimal + frac : ""}`
}

const fixed = (n: number, decimals: number, locale: Locale) => n.toFixed(decimals).replace(".", LOCALES[locale].decimal)

/** How each format draws a number; `d` is the decimals a style asked for (the format's own default when absent). */
const NUMBER_FORMATS: Record<Format, (n: number, l: Locale, d: number | undefined) => string> = {
  general: (n, l, d) => (d === undefined ? numText(n).replace(".", LOCALES[l].decimal) : fixed(n, d, l)),
  number: (n, l, d) => group(n, d ?? 2, l),
  currency: (n, l, d) => CURRENCY[l](group(n, d ?? 2, l)),
  percent: (n, l, d) => `${group(n * 100, d ?? 2, l)}%`,
  date: (n, l) => formatSerial(n, DATE_PATTERN[l]),
  text: (n, l) => numText(n).replace(".", LOCALES[l].decimal)
}

/** What the grid shows. */
export function formatValue(v: Value, format: Format, locale: Locale, decimals?: number): string {
  if (isError(v)) return errorToLocal(v.error, locale)
  if (v === null) return ""
  if (typeof v === "boolean") return boolToLocal(v, locale)
  if (typeof v === "string") return v
  return NUMBER_FORMATS[format](v, locale, decimals)
}

/** What a cell shows: its value in the number format and decimals of its style id. */
export const formatCell = (v: Value, style: string | undefined, locale: Locale): string => formatValue(v, formatOfStyle(style), locale, decimalsOfStyle(style))

const LOCAL_NUMBER: Record<Locale, RegExp> = {
  en: /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i,
  "pt-BR": /^[+-]?(\d+,?\d*|,\d+)(e[+-]?\d+)?$/i
}
const GROUPED_PT = /^[+-]?\d{1,3}(\.\d{3})+(,\d+)?$/
const BOOL_TEXT: Record<string, boolean> = { TRUE: true, FALSE: false, VERDADEIRO: true, FALSO: false }

/** What a person typed: "=..." is a formula (returned as `formula`), else a number, boolean, text or blank. */
export function parseInput(text: string, locale: Locale): { formula: string } | { value: CellValue } {
  if (text.startsWith("=") && text.length > 1) return { formula: text }
  if (text.startsWith("'")) return { value: text.slice(1) } // a leading apostrophe makes the rest text ('05 stays 05)
  const t = text.trim()
  if (t === "") return { value: null }
  const bool = BOOL_TEXT[t.toUpperCase()]
  if (bool !== undefined) return { value: bool }
  const plain = locale === "pt-BR" && GROUPED_PT.test(t) ? t.replaceAll(".", "") : t
  if (LOCAL_NUMBER[locale].test(plain)) return { value: Number(plain.replace(LOCALES[locale].decimal, ".")) }
  return { value: text }
}
