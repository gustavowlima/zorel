// What every drawer shares: the environment of one frame, the stroke rules and small path helpers. Pure drawing helpers on
// any 2D context; no DOM, no state.
import { type BoardElement, resolveStyle, type SpatialIndex, STROKE_WIDTH } from "@zorel/board-core"
import type { EmbedSource } from "./embed-source"
import type { ImageSource } from "./images"
import type { Palette } from "./palette"
import type { BoardRoutes } from "./routes"

export type Ctx = CanvasRenderingContext2D
export interface Env {
  ctx: Ctx
  p: Palette
  zoom: number
  /** Text under this size on screen is drawn as lines (see `textPxFor`). */
  textPx: number
  dpr: number
  shapes: ReadonlyMap<string, BoardElement>
  /** Where the neighbours are (a frame title asks for the room above it); absent in one-off draws. */
  index?: SpatialIndex
  routes: BoardRoutes
  images?: ImageSource
  embeds?: EmbedSource
}

/** Below this zoom the soft shadows and the finer details are skipped (the frame budget at thousands of elements). */
export const SHADOW_ZOOM = 0.35
/** Alpha of a `subtle` fill and of a highlighter stroke. */
export const SUBTLE = 0.18
export const HIGHLIGHT = 0.35

/** The size on screen (CSS px) under which text is drawn as lines: no letter can be told apart. A crowded view gives up sooner, since real text is what costs most of its frame. */
export const textPxFor = (drawn: number): number => (drawn > 800 ? 3.5 : 2.5)
export const readable = (e: Pick<Env, "zoom" | "textPx">, px: number): boolean => px * e.zoom >= e.textPx

/** The thinnest a line gets on screen, so it shrinks with the board without vanishing. */
const HAIRLINE = 0.6
/** A dash pattern whose gap is under this on screen reads as a solid line, and costs more. */
const DASH_GAP_PX = 1.5

/** A line's width in world units: at 100% and above never under `min` screen pixels; zoomed out it shrinks with the board, down to the hairline. */
export const stroke = (zoom: number, world: number, min = 1): number => Math.max(world, Math.min(min / zoom, Math.max(min, HAIRLINE / zoom)))

export const rounded = (ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void => {
  const k = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + k, y)
  ctx.arcTo(x + w, y, x + w, y + h, k)
  ctx.arcTo(x + w, y + h, x, y + h, k)
  ctx.arcTo(x, y + h, x, y, k)
  ctx.arcTo(x, y, x + w, y, k)
  ctx.closePath()
}

/** The weight of an element's line in world units (the token table of board-core). */
export const weightOf = (el: Pick<BoardElement, "type" | "style">): number => STROKE_WIDTH[el.type][resolveStyle(el).strokeWidth]

/** Sets the dash of a `strokeStyle` for a line `w` wide: dashed `[4w, 3w]`, dotted `[0.1, 2.2w]` with round caps (the SVG uses the same numbers). Solid, `none` and a pattern too small to see clear it. */
export const setDash = (ctx: Ctx, style: string, w: number, zoom: number): void => {
  const gap = style === "dashed" ? w * 3 : style === "dotted" ? w * 2.2 : 0
  if (gap * zoom < DASH_GAP_PX) { ctx.setLineDash([]); return }
  ctx.setLineDash(style === "dashed" ? [w * 4, w * 3] : [0.1, w * 2.2])
  if (style === "dotted") ctx.lineCap = "round"
}

/** Strokes the current path as a line `w` wide in `style` (dash set before, cleared after). */
export const strokeLine = (ctx: Ctx, style: string, w: number, zoom: number): void => {
  ctx.lineWidth = w
  setDash(ctx, style, w, zoom)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.lineCap = "butt"
}
