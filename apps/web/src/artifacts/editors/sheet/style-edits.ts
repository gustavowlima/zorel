// What a style tool changes, as pure functions of the active cell's style: a toggle flips the flag it names, the decimal
// buttons move the count. The dock, the keyboard and the "…" menu all go through these (one place, tested).
import { MAX_DECIMALS, type Style, type StylePatch } from "@zorel/sheet-core"

export type Flag = "b" | "i" | "u" | "x" | "wr"

/** Flip a flag against the active cell: on a cell that has it the whole selection loses it, else the whole selection gets it. */
export const toggled = (style: Style, flag: Flag): StylePatch => ({ [flag]: style[flag] ? null : true })

const DEFAULT_DECIMALS: Readonly<Record<string, number>> = { number: 2, currency: 2, percent: 2 }

/** How many decimals a text shows: the digits after its (locale) decimal mark; a text with a thousands mark is not read. */
export const decimalsShown = (text: string, mark: string): number => {
  const at = text.lastIndexOf(mark)
  return at < 0 ? 0 : /^\d+$/.test(text.slice(at + 1)) ? text.length - at - 1 : 0
}

/** One more (+1) or one fewer (-1) decimal; null where decimals mean nothing (dates, text). `shown`: what a plain number shows now. */
export function decimalsPatch(style: Style, delta: 1 | -1, shown = 0): StylePatch | null {
  if (style.f === "date" || style.f === "text") return null
  const base = style.d ?? (style.f ? (DEFAULT_DECIMALS[style.f] ?? 0) : shown)
  const next = Math.min(MAX_DECIMALS, Math.max(0, base + delta))
  return next === style.d ? null : { d: next }
}
