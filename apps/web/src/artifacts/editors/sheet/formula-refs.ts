// The references inside a formula being typed: where each one is in the text and which cells it names (so both get one colour),
// and where a click on the grid may put a new one. Text only: the parser of sheet-core still decides what the formula means.
import { LOCALES, parseA1Range, type Locale } from "@zorel/sheet-core"
import type { Rect } from "./model"

export interface FormulaRef extends Spot { readonly tab?: string; readonly rect: Rect; readonly color: string }
/** A stretch of the text, `to` exclusive. */
export interface Spot { readonly from: number; readonly to: number }

const COLORS = ["purple", "green", "orange", "blue", "pink", "teal"].map((id) => `var(--palette-c-${id})`)
// A quoted text is matched first, and skipped, so a reference inside it is not one.
const TOKEN = /"(?:[^"]|"")*"?|(?<![\p{L}\p{N}_.$'!])(?:(?:'(?:[^']|'')+'|[\p{L}_][\p{L}\p{N}_]*)!)?\$?[A-Z]{1,3}\$?[1-9]\d{0,6}(?::\$?[A-Z]{1,3}\$?[1-9]\d{0,6})?(?![\p{L}\p{N}_.(!])/giu

/** The references of a draft in order; the same cells always get the same colour. None when it is not a formula. */
export function refsOf(draft: string): FormulaRef[] {
  if (!draft.startsWith("=")) return []
  const colors = new Map<string, string>()
  return [...draft.matchAll(TOKEN)].flatMap((hit) => {
    const [text] = hit
    if (text.startsWith('"')) return []
    const { tab, ...rect } = parseA1Range(text)
    const key = text.replaceAll("$", "").toUpperCase()
    if (!colors.has(key)) colors.set(key, COLORS[colors.size % COLORS.length]!)
    return [{ from: hit.index, to: hit.index + text.length, ...(tab !== undefined ? { tab } : {}), rect, color: colors.get(key)! }]
  })
}

/** Where a reference picked on the grid goes with the caret at `caret`: over the one it touches, or after an operator. Null: a click there is not a pick. */
export function spotAt(draft: string, caret: number, locale: Locale): Spot | null {
  if (!draft.startsWith("=") || caret < 1) return null
  const touched = refsOf(draft).find((ref) => caret >= ref.from && caret <= ref.to)
  if (touched) return { from: touched.from, to: touched.to }
  const before = draft.slice(0, caret)
  if (before.split('"').length % 2 === 0 || /^[\p{L}\p{N}$']/u.test(draft.slice(caret))) return null // inside a text, or against a name or a number
  return `=+-*/^&<>(:${LOCALES[locale].argSep}`.includes(before.trimEnd().slice(-1)) ? { from: caret, to: caret } : null
}
