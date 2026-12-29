// What an absent style field means (the v1 look) and what a newly created element gets. Data tables, no branching:
// the reader fills from `STYLE_DEFAULTS`, the writer omits values equal to it, so v1 files round-trip to the same bytes.
import type { BoardElement, ElementStyle, ElementType, ShapeKind } from "./types"
import type { Head, Route, StrokeWidth } from "./enums"

/** Every field resolved; `fontPx` stays optional because "auto" (shrink to fit) has no number. */
export type ResolvedStyle = Required<Omit<ElementStyle, "fontPx">> & { fontPx?: number }
type Base = Omit<ResolvedStyle, "color">

const base: Base = { stroke: "auto", strokeWidth: "regular", strokeStyle: "solid", fill: "solid", corner: "rounded", fontSize: "auto", textAlign: "center", font: "sans", weight: "regular", textColor: "auto" }
const shape: Base = { ...base, weight: "medium" }

export const STYLE_DEFAULTS: Readonly<Record<ElementType, Base>> = {
  note: { ...base, strokeStyle: "none", weight: "medium" },
  text: { ...base, strokeStyle: "none", fill: "none", corner: "sharp", textAlign: "left" },
  rect: shape,
  ellipse: shape,
  diamond: shape,
  frame: { ...base, fill: "subtle", textAlign: "left", weight: "bold" },
  arrow: { ...base, corner: "sharp", fill: "none", weight: "medium" },
  freehand: { ...base, corner: "sharp" },
  image: { ...base, strokeStyle: "none", fill: "none", corner: "sharp" },
  embed: { ...base, strokeStyle: "none", fill: "none", corner: "rounded" }
}

/** The text fields every element that shows text honours. */
const TEXT_STYLE = ["font", "weight", "textColor", "fontPx"] as const
const SHAPE_STYLE = ["color", "stroke", "strokeWidth", "strokeStyle", "fill", "corner", "fontSize", "textAlign", ...TEXT_STYLE] as const

/** Fields an element of each type honours; anything else in a style patch is skipped (not an error). */
export const STYLE_SUPPORT: Readonly<Record<ElementType, ReadonlyArray<keyof ElementStyle>>> = {
  note: ["color", "fontSize", "textAlign", ...TEXT_STYLE],
  text: ["color", "fontSize", "textAlign", ...TEXT_STYLE],
  rect: SHAPE_STYLE,
  ellipse: SHAPE_STYLE,
  diamond: SHAPE_STYLE,
  frame: ["color", "fill", ...TEXT_STYLE],
  arrow: ["color", "strokeWidth", "strokeStyle", "fill", ...TEXT_STYLE],
  freehand: ["color", "strokeWidth", "fill"],
  image: [],
  embed: []
}

/** Stroke weight tokens in world units; arrows are a little heavier at `regular` (today's 2.5). */
const WIDTHS: Record<StrokeWidth, number> = { thin: 1, regular: 2, bold: 4, heavy: 6 }
export const STROKE_WIDTH: Readonly<Record<ElementType, Record<StrokeWidth, number>>> = {
  note: WIDTHS, text: WIDTHS, rect: WIDTHS, ellipse: WIDTHS, diamond: WIDTHS, frame: WIDTHS, image: WIDTHS, embed: WIDTHS, freehand: WIDTHS,
  arrow: { thin: 1.5, regular: 2.5, bold: 4, heavy: 6 }
}

/** Font size tokens in px (`auto` shrinks to fit, so it has no entry). */
export const FONT_PX = { s: 13, m: 16, l: 26, xl: 40 } as const
/** Bounds of an exact text size (`fontPx`) and the presets the size control offers. */
export const FONT_PX_MIN = 8
export const FONT_PX_MAX = 200
export const FONT_PX_PRESETS = [12, 14, 16, 20, 24, 32, 48, 64] as const
/** Weight tokens as CSS font-weight numbers. */
export const WEIGHT_CSS = { regular: 400, medium: 500, bold: 700 } as const
/** Font family tokens as CSS stacks (system fonts only; single quotes so the stack can sit in an SVG attribute). */
export const FONT_STACKS = {
  sans: "system-ui, sans-serif",
  serif: "ui-serif, Georgia, 'Times New Roman', serif",
  mono: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
  hand: "'Bradley Hand', 'Segoe Print', 'Comic Sans MS', cursive"
} as const
/** The text size of an element in px, or null when it shrinks to fit (`fontSize: auto` and no `fontPx`). */
export const fixedPx = (s: Pick<ResolvedStyle, "fontPx" | "fontSize">): number | null => s.fontPx ?? (s.fontSize === "auto" ? null : FONT_PX[s.fontSize])
export const fixedPxOf = (el: Pick<BoardElement, "type" | "style">): number | null => fixedPx(resolveStyle(el))

/** Corner radius of a `rounded` element, per type (a shape's own corners come from `corner`). */
export const CORNER_RADIUS: Readonly<Record<ElementType, number>> = { note: 10, text: 0, rect: 8, ellipse: 8, diamond: 8, frame: 14, arrow: 0, freehand: 0, image: 0, embed: 10 }

export const NOTE_SIZES = { card: { w: 160, h: 120 }, square: { w: 160, h: 160 }, wide: { w: 240, h: 160 } } as const

/** Absent connector fields (what every v1 arrow means). */
export const ARROW_DEFAULTS: { route: Route; startHead: Head; endHead: Head; bend: number; labelAt: number } = { route: "straight", startHead: "none", endHead: "open", bend: 0.5, labelAt: 0.5 }
/** What a tool or an agent creates (spec 3.6). */
export const NEW_ARROW: { route: Route; endHead: Head } = { route: "elbow", endHead: "arrow" }

/** Style a freshly created element carries beyond the colour (flat shapes, readable text size). */
export const NEW_STYLE: Readonly<Partial<Record<ElementType, Partial<ElementStyle>>>> = {
  note: { fontSize: "m" },
  text: { fontSize: "m" },
  rect: { strokeStyle: "none", fontSize: "m" }
}
/** Default colour of a newly created element when the caller names none. */
export const NEW_COLOR: Readonly<Partial<Record<ElementType, string>>> = { note: "yellow", rect: "blue" }

/** The shape kind a type draws when `shape` is absent. */
export const SHAPE_OF_TYPE: Readonly<Partial<Record<ElementType, ShapeKind>>> = { rect: "rect", ellipse: "ellipse", diamond: "diamond" }
export const shapeKindOf = (el: Pick<BoardElement, "type" | "shape">): ShapeKind | null => el.shape ?? SHAPE_OF_TYPE[el.type] ?? null

/** The corner radius an element draws with; a pill's is half its short side. */
export const radiusOf = (el: Pick<BoardElement, "type" | "style" | "w" | "h">): number => {
  const corner = resolveStyle(el).corner
  return corner === "sharp" ? 0 : corner === "pill" ? Math.min(el.w, el.h) / 2 : CORNER_RADIUS[el.type]
}

export const resolveStyle = (el: Pick<BoardElement, "type" | "style">): ResolvedStyle => ({ ...STYLE_DEFAULTS[el.type], ...el.style })
export const strokeWidthOf = (el: Pick<BoardElement, "type" | "style">): number => STROKE_WIDTH[el.type][el.style.strokeWidth ?? "regular"]
