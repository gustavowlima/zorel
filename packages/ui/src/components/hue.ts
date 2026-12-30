// The colours an agent wears: twelve named hues in a fixed order, or a colour of the person's own fitted into the hues'
// family so the face's white eyes stay readable. Port of crates/zorel-model/src/hue.rs.
import { HUES } from "./agent-face"

export type Rgb = [number, number, number]
export type Hue = { kind: "named"; index: number } | { kind: "custom"; rgb: Rgb }

/** The eyes are near white on the face: white must read on a colour at least this well. */
export const MIN_EYE_CONTRAST = 2
const L_MIN = 0.66
const L_MAX = 0.8
const C_MAX = 0.16
const L_FAMILY = 0.76
const C_FAMILY = 0.14
/** How many hues an agent's place picks from before anyone chooses. */
const DERIVED = 6

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const gamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)

/** `#rrggbb` (the `#` optional, any case) as channels; undefined for anything else. */
export function parseRgb(value: string): Rgb | undefined {
  const digits = value.trim().replace(/^#/, "")
  if (!/^[0-9a-fA-F]{6}$/.test(digits)) return undefined
  const n = Number.parseInt(digits, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export const toHex = ([r, g, b]: Rgb) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`

/** The WCAG contrast ratio of white text on a colour (1 to 21). */
export function contrastWithWhite(rgb: Rgb): number {
  const [r, g, b] = rgb.map((v) => linear(v / 255)) as Rgb
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)
}

function toOklab(rgb: Rgb): [number, number, number] {
  const [r, g, b] = rgb.map((v) => linear(v / 255)) as Rgb
  const l = Math.cbrt(0.41222147 * r + 0.53633255 * g + 0.05144599 * b)
  const m = Math.cbrt(0.2119035 * r + 0.6806995 * g + 0.10739696 * b)
  const s = Math.cbrt(0.08830246 * r + 0.28171885 * g + 0.6299787 * b)
  return [0.21045426 * l + 0.7936178 * m - 0.004072047 * s, 1.9779985 * l - 2.4285922 * m + 0.4505937 * s, 0.025904037 * l + 0.78277177 * m - 0.80867577 * s]
}

function fromOklab(l: number, a: number, b: number): Rgb {
  const l_ = (l + 0.39633778 * a + 0.21580376 * b) ** 3
  const m_ = (l - 0.105561346 * a - 0.06385417 * b) ** 3
  const s_ = (l - 0.08948418 * a - 1.2914855 * b) ** 3
  return [4.0767417 * l_ - 3.3077116 * m_ + 0.23096994 * s_, -1.268438 * l_ + 2.6097574 * m_ - 0.3413194 * s_, -0.0041960863 * l_ - 0.7034186 * m_ + 1.7076147 * s_].map(gamma) as Rgb
}

const oklch = (rgb: Rgb): [number, number, number] => {
  const [l, a, b] = toOklab(rgb)
  return [l, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360]
}

/** The OKLCH colour as bytes, its chroma lowered until it fits sRGB. */
function inGamut(l: number, c: number, h: number): Rgb {
  const rad = (h * Math.PI) / 180
  for (;;) {
    const rgb = fromOklab(l, c * Math.cos(rad), c * Math.sin(rad))
    if (rgb.every((v) => v >= -0.0005 && v <= 1.0005) || c <= 0) return rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)) as Rgb
    c = Math.max(0, c - 0.005)
  }
}

/** A colour of one's own, brought into the hues' family: its hue kept, its lightness clamped, its chroma capped, then
 *  darkened until white eyes read on it at `MIN_EYE_CONTRAST`. */
export function fit(rgb: Rgb): Rgb {
  const [l0, c0, h] = oklch(rgb)
  let l = Math.min(L_MAX, Math.max(L_MIN, l0))
  const c = Math.min(C_MAX, c0)
  for (;;) {
    const out = inGamut(l, c, h)
    if (contrastWithWhite(out) >= MIN_EYE_CONTRAST || l <= L_MIN) return out
    l -= 0.01
  }
}

/** Where each named hue sits on the circle, in degrees (its token in tokens.css); the two quiet ones have hardly any. */
const DEGREES: Record<(typeof HUES)[number], number> = { rose: 4, coral: 42, gold: 86, lime: 122, sage: 150, aqua: 182, sky: 238, iris: 271, lavender: 300, orchid: 328, sand: 66, slate: 256 }
/** The named hues as a person looks for one: round the circle, then the two quiet ones. */
export const HUES_IN_ORDER = Object.keys(DEGREES) as (typeof HUES)[number][]

/** The family's colour at a place on the hue circle. */
export const ofDegree = (degree: number): Rgb => fit(inGamut(L_FAMILY, C_FAMILY, degree))
/** The place on the hue circle of a stored colour. */
export const degreeOf = (value: string | null | undefined): number => {
  const hue = value ? parseHue(value) : undefined
  return hue === undefined ? 0 : hue.kind === "named" ? DEGREES[HUES[hue.index]!] : Math.round(oklch(hue.rgb)[2]) % 360
}

/** A stored colour: a key, or `#rrggbb` (any case), fitted. Undefined for anything else (and for a blank). */
export function parseHue(value: string): Hue | undefined {
  const v = value.trim()
  const index = HUES.indexOf(v as (typeof HUES)[number])
  if (index >= 0) return { kind: "named", index }
  if (!v.startsWith("#")) return undefined
  const rgb = parseRgb(v)
  return rgb ? { kind: "custom", rgb: fit(rgb) } : undefined
}

/** What is stored: the key, or the colour as lower-case `#rrggbb`. */
export const hueKey = (hue: Hue): string => (hue.kind === "named" ? HUES[hue.index % HUES.length]! : toHex(hue.rgb))

/** An agent's hue: the colour the person chose, else the hue of its place (what every agent had before the choice). */
export const agentHue = (color: string | null | undefined, position: number): Hue => (color ? parseHue(color) : undefined) ?? { kind: "named", index: position % DERIVED }

/** What a typed colour amounts to: the fitted colour (undefined when it isn't one) and whether to say it isn't. */
export function readTyped(typed: string): { rgb: Rgb | undefined; invalid: boolean } {
  const parsed = parseRgb(typed)
  const rgb = parsed ? fit(parsed) : undefined
  return { rgb, invalid: rgb === undefined && typed.trim() !== "" }
}
