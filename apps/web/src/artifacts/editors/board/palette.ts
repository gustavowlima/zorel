// Colours for the canvas, read from the design tokens (CSS custom properties) once per mount: a canvas cannot use
// `var(--x)` itself. An element's colour is a token name (board-core `COLORS`); this maps it to a fill and an ink.
import { COLORS } from "@zorel/board-core"

export interface Palette {
  bg: string
  dot: string
  text: string
  muted: string
  line: string
  accent: string
  accentSoft: string
  surface: string
  frameFill: string
  danger: string
  font: string
  /** The fill of a colour token. */
  fill(token: string): string
  /** The text colour that reads on that fill. */
  ink(token: string): string
}

// Which design token carries each board colour (the series hues); the board-core hex is the fallback when a token is missing.
const TOKEN: Readonly<Record<string, string>> = {
  yellow: "--color-series-4", blue: "--color-series-1", green: "--color-series-3", pink: "--color-series-5",
  orange: "--color-series-2", purple: "--color-series-7", gray: "--color-text-dim"
}

export const resolvePalette = (host: Element): Palette => {
  const css = getComputedStyle(host)
  const get = (name: string, fallback: string): string => css.getPropertyValue(name).trim() || fallback
  const surface = get("--color-bg-raised", "#111112")
  const text = get("--color-text", "#ffffff")
  const dark = get("--color-bg-canvas", "#0c0c0e")
  return {
    bg: dark,
    dot: get("--color-border", "rgba(255,255,255,0.09)"),
    text,
    muted: get("--color-text-muted", "rgba(235,235,245,0.6)"),
    line: get("--color-border-strong", "rgba(255,255,255,0.14)"),
    accent: get("--color-accent", "#0a84ff"),
    accentSoft: get("--color-accent-soft", "rgba(42,106,240,0.16)"),
    surface,
    frameFill: get("--color-bg-hover", "rgba(255,255,255,0.05)"),
    danger: get("--color-danger", "#ff453a"),
    font: css.fontFamily || "system-ui, sans-serif",
    fill: (token) => (token === "default" ? surface : get(TOKEN[token] ?? "", COLORS[token] ?? surface)),
    ink: (token) => (token === "default" ? text : dark)
  }
}
