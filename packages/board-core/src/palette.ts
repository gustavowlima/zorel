// The 14 colour ids (spec 044 board addendum 3.2). Ids are stored in files: add, never rename or remove. `fill`/`edge`/`ink`
// feed the SVG export; the web renderer keeps its own dark-canvas swatches keyed by the same ids (`default` is a dark surface there).

export interface Swatch { fill: string; edge: string; ink: string }

export const SWATCHES: Readonly<Record<string, Swatch>> = {
  default: { fill: "#FFFFFF", edge: "#1F2937", ink: "#1F2937" },
  yellow: { fill: "#FFE680", edge: "#E2BF3D", ink: "#3A3109" },
  orange: { fill: "#FFCDA0", edge: "#F0964A", ink: "#47260C" },
  red: { fill: "#FFB9B0", edge: "#EE6A5E", ink: "#4A1612" },
  terracotta: { fill: "#E8A48A", edge: "#C8704F", ink: "#4A1F0F" },
  pink: { fill: "#FFC3DD", edge: "#EE7FB1", ink: "#481632" },
  purple: { fill: "#D3C8FF", edge: "#9C88F2", ink: "#2A2058" },
  blue: { fill: "#A9D3FF", edge: "#5BA3F2", ink: "#12304F" },
  teal: { fill: "#A6ECE6", edge: "#3EBFB6", ink: "#0E3A37" },
  green: { fill: "#B0EBC6", edge: "#4DC283", ink: "#103822" },
  tan: { fill: "#E8D5B5", edge: "#C2A878", ink: "#3D2F14" },
  gray: { fill: "#DEE0E8", edge: "#9399AA", ink: "#24262E" },
  ink: { fill: "#2A2C33", edge: "#0F1014", ink: "#F4F4F6" },
  white: { fill: "#FFFFFF", edge: "#C9CCD6", ink: "#1B1C22" }
}

export const COLOR_IDS: readonly string[] = Object.keys(SWATCHES)

/** Colour id -> fill hex (the SVG background and fills). */
export const COLORS: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(SWATCHES).map(([k, v]) => [k, v.fill]))

const CUSTOM = /^#[0-9a-f]{6}$/
const SHORT = /^#[0-9a-fA-F]{3}$/
const LONG = /^#[0-9a-fA-F]{6}$/

/** True for the canonical stored custom colour: lowercase "#rrggbb". */
export const isCustomColor = (v: unknown): v is string => typeof v === "string" && CUSTOM.test(v)

/** "#rgb" / "#RRGGBB" -> "#rrggbb"; null for anything else (no alpha, no names, no missing "#"). */
export const normalizeCustomColor = (v: unknown): string | null => {
  if (typeof v !== "string") return null
  const t = v.trim()
  if (SHORT.test(t)) return `#${[...t.slice(1)].map((c) => c + c).join("")}`.toLowerCase()
  return LONG.test(t) ? t.toLowerCase() : null
}

export type ParsedColor = { kind: "id"; id: string } | { kind: "custom"; hex: string }

/** A colour value is a palette id (known or from a newer file: kept as written) or a custom hex. Null when it is neither. */
export const parseColor = (v: unknown): ParsedColor | null => {
  if (typeof v !== "string" || v === "") return null
  if (v.startsWith("#")) { const hex = normalizeCustomColor(v); return hex ? { kind: "custom", hex } : null }
  return { kind: "id", id: v }
}

/** The canonical stored form of a colour value, or null when invalid. */
export const canonicalColor = (v: unknown): string | null => { const p = parseColor(v); return p ? (p.kind === "custom" ? p.hex : p.id) : null }

const channel = (c: number): number => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
/** WCAG relative luminance of "#rrggbb". */
export const luminance = (hex: string): number => {
  const n = parseInt(hex.slice(1), 16)
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
}
const contrast = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
const DARK_INK = "#1b1c22", LIGHT_INK = "#ffffff"

/** Readable text colour (dark or light) on any fill: the one with the higher WCAG contrast. Palette ids use their own ink. */
export const inkFor = (fill: string): string => {
  const p = parseColor(fill)
  if (p?.kind === "id") return (SWATCHES[p.id] ?? SWATCHES.default!).ink
  const l = luminance(p?.hex ?? "#ffffff")
  return contrast(l, luminance(DARK_INK)) >= contrast(l, luminance(LIGHT_INK)) ? DARK_INK : LIGHT_INK
}

const darken = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16)
  const c = (v: number) => Math.round(v * 0.72).toString(16).padStart(2, "0")
  return `#${c((n >> 16) & 255)}${c((n >> 8) & 255)}${c(n & 255)}`
}

/** An unknown id (a newer file) falls back to `default`; a custom hex gets a darker edge and a readable ink. */
export const swatchOf = (id: string): Swatch => {
  const p = parseColor(id)
  if (p?.kind === "custom") return { fill: p.hex, edge: darken(p.hex), ink: inkFor(p.hex) }
  return SWATCHES[id] ?? SWATCHES.default!
}

/** Colours in use on a board (ids and custom hex, not `default`/`auto`), most used first, ties by the most recently stacked. For a "used here" picker row. */
export const colorsUsed = (board: { elements: ReadonlyArray<{ style: { color: string; stroke?: string } }> }): string[] => {
  const seen = new Map<string, { n: number; last: number }>()
  board.elements.forEach((e, i) => {
    for (const c of [e.style.color, e.style.stroke]) {
      if (!c || c === "default" || c === "auto") continue
      const cur = seen.get(c)
      seen.set(c, { n: (cur?.n ?? 0) + 1, last: i })
    }
  })
  return [...seen].sort((a, b) => b[1].n - a[1].n || b[1].last - a[1].last || (a[0] < b[0] ? -1 : 1)).map(([c]) => c)
}
