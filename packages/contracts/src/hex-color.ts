// The custom colour every artifact kind accepts besides its palette ids: "#rgb" or "#rrggbb" (never alpha, names or a missing
// "#"), stored as lowercase "#rrggbb". The board, sheet and doc models and the agent tools all validate with this one rule.
const SHORT = /^#[0-9a-fA-F]{3}$/
const LONG = /^#[0-9a-fA-F]{6}$/

/** "#rgb" / "#RRGGBB" -> "#rrggbb"; null for anything else. */
export const normalizeHexColor = (v: unknown): string | null => {
  if (typeof v !== "string") return null
  const t = v.trim()
  if (SHORT.test(t)) return `#${[...t.slice(1)].map((c) => c + c).join("")}`.toLowerCase()
  return LONG.test(t) ? t.toLowerCase() : null
}

/** A palette id or a valid hex colour, in its stored form; null when it is neither (`ids` are the kind's palette ids). */
export const canonicalPaletteOrHex = (v: unknown, ids: readonly string[]): string | null =>
  typeof v === "string" && ids.includes(v) ? v : normalizeHexColor(v)
