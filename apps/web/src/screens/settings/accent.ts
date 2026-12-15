// The action colour (GPUI zorel-model prefs.rs + theme/accent.rs): a colour typed as #rrggbb or picked from the presets.
// White text must read on it (WCAG AA), because the primary buttons carry white text. One choice sets every accent token.
import { saveAccent, savedAccent } from "./local-prefs.ts"

export const PRESET_ACCENTS = ["#4f46e5", "#7c3aed", "#0f766e", "#be123c", "#475569"] as const
/** The theme's own blue: what the field shows before any choice (tokens.css `--color-accent`). */
export const DEFAULT_ACCENT = "#0a84ff"
const MIN_ACCENT_CONTRAST = 4.5

type AccentRefusal = "format" | "contrast"
type AccentCheck = { ok: true; hex: string } | { ok: false; refusal: AccentRefusal }

/** `#rrggbb` (the `#` optional) as its channels; null when it is not one. */
function accentRgb(value: string): [number, number, number] | null {
  const digits = value.trim().replace(/^#/, "")
  if (!/^[0-9a-f]{6}$/i.test(digits)) return null
  const n = parseInt(digits, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const linear = (c: number) => {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const luminance = ([r, g, b]: [number, number, number]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)

/** The WCAG contrast of white text on a colour (1 to 21). */
export const contrastWithWhite = (rgb: [number, number, number]) => 1.05 / (luminance(rgb) + 0.05)

const hex = (rgb: [number, number, number]) => `#${rgb.map((c) => c.toString(16).padStart(2, "0")).join("")}`

/** A blank colour is the theme's blue (""); otherwise lower-case hex, refused unless white text reads on it. */
export function checkAccent(value: string): AccentCheck {
  if (value.trim() === "") return { ok: true, hex: "" }
  const rgb = accentRgb(value)
  if (!rgb) return { ok: false, refusal: "format" }
  if (contrastWithWhite(rgb) < MIN_ACCENT_CONTRAST) return { ok: false, refusal: "contrast" }
  return { ok: true, hex: hex(rgb) }
}

const TOKENS = ["--color-accent", "--color-accent-hover", "--color-accent-text", "--color-accent-soft", "--color-accent-faint", "--color-accent-line"] as const

/** Sets every accent token from the colour ("" puts the theme's own back). The hover and text tones mix in OKLab, as the web's. */
export function applyAccent(colour: string, root: HTMLElement = document.documentElement) {
  const checked = checkAccent(colour)
  if (!checked.ok || checked.hex === "") {
    for (const name of TOKENS) root.style.removeProperty(name)
    return
  }
  const c = checked.hex
  root.style.setProperty("--color-accent", c)
  root.style.setProperty("--color-accent-hover", `color-mix(in oklab, ${c} 86%, black)`)
  root.style.setProperty("--color-accent-text", `color-mix(in oklab, ${c} 55%, white)`)
  root.style.setProperty("--color-accent-soft", `color-mix(in srgb, ${c} 16%, transparent)`)
  root.style.setProperty("--color-accent-faint", `color-mix(in srgb, ${c} 8%, transparent)`)
  root.style.setProperty("--color-accent-line", `color-mix(in srgb, ${c} 35%, transparent)`)
}

/** Applies the colour kept on this computer: call once when the app starts (the shell does; Settings also does on open). */
export const applySavedAccent = () => applyAccent(savedAccent())

/** Chooses a colour: applied at once and kept. A refused colour changes nothing. */
export function chooseAccent(value: string): AccentCheck {
  const checked = checkAccent(value)
  if (checked.ok) {
    saveAccent(checked.hex)
    applyAccent(checked.hex)
  }
  return checked
}
