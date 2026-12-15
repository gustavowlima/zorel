// Colours for the canvas, read from the design tokens (CSS custom properties) once per mount: a canvas cannot use
// `var(--x)` itself. An element colour is a palette id or a custom `#rrggbb`; the swatches (fill, edge, ink) come from
// board-core (`swatchOf`), the one table the SVG export also reads. Only `default` is a web concern: on the dark canvas it
// is a surface that follows the app tokens, and lines and text in it use the text token.
import { swatchOf } from "@zorel/board-core"

export interface Swatch { fill: string; edge: string; ink: string }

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
  /** Alignment guides while dragging: a magenta that reads on the dark canvas and never mixes with the blue selection. */
  guide: string
  font: string
  /** Fill, outline and readable text colour of a colour value (id or custom hex). */
  swatch(token: string): Swatch
  /** The fill of a colour value. */
  fill(token: string): string
  /** The text colour that reads on that fill. */
  ink(token: string): string
  /** The outline colour of a colour value. */
  edge(token: string): string
  /** The colour of a line that IS the element (connector, pencil, text): `default` and `ink` follow the text token, so they read on the dark canvas. */
  stroke(token: string): string
  /** The colour of a highlighter stroke: the light fill of the swatch (the deeper edge goes muddy once translucent over the dark canvas). */
  highlight(token: string): string
  /** The fill of a handle. */
  handle: string
}

/** Ids whose line colour is the theme text colour (near-black `ink` would vanish on the dark canvas). */
const LINE_IS_TEXT: ReadonlySet<string> = new Set(["default", "ink"])

export const resolvePalette = (host: Element): Palette => {
  const css = getComputedStyle(host)
  const get = (name: string, fallback: string): string => css.getPropertyValue(name).trim() || fallback
  const surface = get("--color-bg-raised", "#111112")
  // A default shape sits a step above the canvas so it reads as a surface, not a hole.
  const raised = "#202024"
  const muted = get("--color-text-muted", "rgba(235,235,245,0.6)")
  const text = get("--color-text", "#ffffff")
  const dark = get("--color-bg-canvas", "#0c0c0e")
  const swatches = new Map<string, Swatch>()
  const swatch = (token: string): Swatch => {
    const hit = swatches.get(token)
    if (hit) return hit
    const s: Swatch = token === "default" ? { fill: raised, edge: muted, ink: text } : swatchOf(token)
    swatches.set(token, s)
    return s
  }
  return {
    bg: dark,
    dot: get("--color-border", "rgba(255,255,255,0.09)"),
    text,
    muted,
    line: get("--color-border-strong", "rgba(255,255,255,0.14)"),
    accent: get("--color-accent", "#0a84ff"),
    accentSoft: get("--color-accent-soft", "rgba(42,106,240,0.16)"),
    surface,
    frameFill: get("--color-bg-hover", "rgba(255,255,255,0.05)"),
    danger: get("--color-danger", "#ff453a"),
    guide: get("--color-guide", "#ff3ea5"),
    font: css.fontFamily || "system-ui, sans-serif",
    handle: "#ffffff",
    swatch,
    fill: (token) => swatch(token).fill,
    ink: (token) => swatch(token).ink,
    edge: (token) => swatch(token).edge,
    highlight: (token) => (LINE_IS_TEXT.has(token) ? text : swatch(token).fill),
    stroke: (token) => (LINE_IS_TEXT.has(token) ? text : token.startsWith("#") ? swatch(token).fill : swatch(token).edge)
  }
}
