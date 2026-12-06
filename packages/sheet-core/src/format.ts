// Cell formats and typed input. A style id is looked up by prefix, so later styles (bold, colour) extend the table.
import { numText } from "./formula/coerce.ts"
import { formatSerial } from "./formula/functions/date.ts"
import { boolToLocal, errorToLocal, LOCALES, type Locale } from "./locale.ts"
import { isError, type CellValue, type Value } from "./types.ts"

export const FORMATS = ["general", "number", "currency", "percent", "date", "text"] as const
export type Format = (typeof FORMATS)[number]

const CURRENCY: Record<Locale, (s: string) => string> = { en: (s) => `$${s}`, "pt-BR": (s) => `R$ ${s}` }
const DATE_PATTERN: Record<Locale, string> = { en: "yyyy-mm-dd", "pt-BR": "dd/mm/yyyy" }

const STYLE_PREFIX = "f:"
export const styleOfFormat = (f: Format): string | undefined => (f === "general" ? undefined : `${STYLE_PREFIX}${f}`)
export const formatOfStyle = (s: string | undefined): Format => {
  const f = s?.startsWith(STYLE_PREFIX) ? s.slice(STYLE_PREFIX.length) : "general"
  return (FORMATS as readonly string[]).includes(f) ? (f as Format) : "general"
}

const group = (n: number, decimals: number, locale: Locale) => {
  const { decimal, thousands } = LOCALES[locale]
  const [int, frac] = Math.abs(n).toFixed(decimals).split(".")
  return `${n < 0 ? "-" : ""}${int!.replace(/\B(?=(\d{3})+(?!\d))/g, thousands)}${frac ? decimal + frac : ""}`
}

const NUMBER_FORMATS: Record<Format, (n: number, l: Locale) => string> = {
  general: (n, l) => numText(n).replace(".", LOCALES[l].decimal),
  number: (n, l) => group(n, 2, l),
  currency: (n, l) => CURRENCY[l](group(n, 2, l)),
  percent: (n, l) => `${group(n * 100, 2, l)}%`,
  date: (n, l) => formatSerial(n, DATE_PATTERN[l]),
  text: (n, l) => numText(n).replace(".", LOCALES[l].decimal)
}

/** What the grid shows. */
export function formatValue(v: Value, format: Format, locale: Locale): string {
  if (isError(v)) return errorToLocal(v.error, locale)
  if (v === null) return ""
  if (typeof v === "boolean") return boolToLocal(v, locale)
  if (typeof v === "string") return v
  return NUMBER_FORMATS[format](v, locale)
}

const LOCAL_NUMBER: Record<Locale, RegExp> = {
  en: /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i,
  "pt-BR": /^[+-]?(\d+,?\d*|,\d+)(e[+-]?\d+)?$/i
}
const GROUPED_PT = /^[+-]?\d{1,3}(\.\d{3})+(,\d+)?$/
const BOOL_TEXT: Record<string, boolean> = { TRUE: true, FALSE: false, VERDADEIRO: true, FALSO: false }

/** What a person typed: "=..." is a formula (returned as `formula`), else a number, boolean, text or blank. */
export function parseInput(text: string, locale: Locale): { formula: string } | { value: CellValue } {
  if (text.startsWith("=") && text.length > 1) return { formula: text }
  const t = text.trim()
  if (t === "") return { value: null }
  const bool = BOOL_TEXT[t.toUpperCase()]
  if (bool !== undefined) return { value: bool }
  const plain = locale === "pt-BR" && GROUPED_PT.test(t) ? t.replaceAll(".", "") : t
  if (LOCAL_NUMBER[locale].test(plain)) return { value: Number(plain.replace(LOCALES[locale].decimal, ".")) }
  return { value: text }
}
