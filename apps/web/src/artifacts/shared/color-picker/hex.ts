// Hex helpers of the colour picker. Validation is board-core's (`normalizeCustomColor`: "#rgb" or "#rrggbb", never alpha or
// names), so what the picker accepts is exactly what a board file can store.
import { normalizeCustomColor } from "@zorel/board-core"

export { normalizeCustomColor }

const channels = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const hex2 = (v: number): string => Math.round(v).toString(16).padStart(2, "0")

/** `hex` moved `t` (0..1) of the way to `toward`; both canonical "#rrggbb". */
export const mix = (hex: string, toward: string, t: number): string => {
  const a = channels(hex), b = channels(toward)
  return `#${a.map((v, i) => hex2(v + (b[i]! - v) * t)).join("")}`
}

/** A light tint of a colour: the colour moved 60% towards white. */
export const tintOf = (hex: string, t = 0.6): string => mix(hex, "#ffffff", t)

/** Accepts what a person types ("ABC", "#abc", "#AABBCC"): the canonical hex, or null when invalid (never applied). */
export const parseTyped = (text: string): string | null => {
  const t = text.trim()
  return normalizeCustomColor(t.startsWith("#") ? t : `#${t}`)
}
