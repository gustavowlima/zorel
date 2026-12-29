// The scene and the overlay on a Canvas 2D context. Elements are drawn by a table keyed by type (no chain on the type); the
// drawers live in `draw-shape.ts` (bodies) and `draw-connector.ts` (arrows), text in `draw-text.ts`. Pure drawing: no DOM,
// no state beyond the caches in those files. Works on any 2D context, so the frame cost can be measured with a recording one.
import { type Anchor, type PathHandle, pathHandles } from "./connector-handles"
import { drawGuides } from "./draw-guides"
import { type Board, type BoardElement, boundsOf, byId, center, resolveStyle, shapeKindOf, SHAPES, type SpatialIndex, STROKE_WIDTH, union } from "@zorel/board-core"
import type { Overlay } from "./renderer"
import type { ImageSource } from "./images"
import type { Palette } from "./palette"
import { type Ctx, type Env, rounded, textPxFor } from "./draw-base"
import { drawArrow, labelBox, pathOf } from "./draw-connector"
import { drawEmbed } from "./draw-embed"
import type { EmbedSource } from "./embed-source"
import { drawBody, drawFrame, drawFreehand, drawImage, radiusOf } from "./draw-shape"
import { HANDLE_IDS, handlePoint, PLUS_SIDES, plusPoint } from "./handles"
import { type Pin, PIN_R, pinsOf } from "./pins"
import { shapePath, trace } from "./path-cache"
import { type BoardRoutes, createRouter, type Router } from "./routes"
import { type Viewport, visibleRect } from "./viewport"

export type { Ctx }
export { familyOf, fontPxOf, textInkOf, weightFor } from "./draw-text"

const DRAWERS: Readonly<Record<BoardElement["type"], (e: Env, el: BoardElement) => void>> = {
  note: drawBody,
  text: drawBody,
  rect: drawBody,
  ellipse: drawBody,
  diamond: drawBody,
  frame: drawFrame,
  arrow: drawArrow,
  freehand: drawFreehand,
  image: drawImage,
  embed: drawEmbed
}

/** Opacity of the shape being drawn and of the placement preview: one value, so both read as the same kind of preview. */
export const GHOST_ALPHA = 0.6

/** The router used when a caller gives none (tests, one-off draws); the canvas renderer owns its own. */
const shared = createRouter()

/** The dot grid: the step doubles as the zoom drops so the dots stay about 24 screen pixels apart or more, and they fade out with the zoom. */
const dots = (ctx: Ctx, v: Viewport, size: { w: number; h: number }, p: Palette): void => {
  let step = 24
  while (step * v.zoom < 20) step *= 2
  const fade = Math.min(1, (step * v.zoom - 8) / 16)
  if (fade <= 0) return
  ctx.fillStyle = p.dot
  ctx.globalAlpha = fade
  const d = Math.max(1.5 / v.zoom, 1)
  const x0 = Math.floor(-v.panX / v.zoom / step) * step, y0 = Math.floor(-v.panY / v.zoom / step) * step
  for (let x = x0; x < x0 + size.w / v.zoom + step; x += step) for (let y = y0; y < y0 + size.h / v.zoom + step; y += step) ctx.fillRect(x - d / 2, y - d / 2, d, d)
  ctx.globalAlpha = 1
}

export interface SceneStats { drawn: number; routes: BoardRoutes }

/** Draws the elements `ids` (already culled, in z order) under the viewport. The caller sized the canvas; `dpr` is its pixel ratio; `router` keeps routes between frames. */
export const drawScene = (ctx: Ctx, board: Board, ids: readonly string[], v: Viewport, size: { w: number; h: number }, dpr: number, p: Palette, images?: ImageSource, router: Router = shared, embeds?: EmbedSource, index?: SpatialIndex): SceneStats => {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = p.bg
  ctx.fillRect(0, 0, size.w * dpr, size.h * dpr)
  ctx.setTransform(dpr * v.zoom, 0, 0, dpr * v.zoom, dpr * v.panX, dpr * v.panY)
  dots(ctx, v, size, p)
  const shapes = byId(board)
  const visible = ids.flatMap((id) => { const el = shapes.get(id); return el ? [el] : [] })
  const routes = router.route(visible.filter((el) => el.type === "arrow"), shapes)
  const env: Env = { ctx, p, zoom: v.zoom, textPx: textPxFor(visible.length), dpr, shapes, routes, ...(images ? { images } : {}), ...(embeds ? { embeds } : {}), ...(index ? { index } : {}) }
  for (const el of visible) DRAWERS[el.type](env, el)
  return { drawn: visible.length, routes }
}

/** A name chip: a pill in the person's colour with white text; `px` is the size of one screen pixel in world units. */
const chip = (ctx: Ctx, p: Palette, label: string, x: number, y: number, hue: number, px: number): void => {
  ctx.font = `600 ${11 * px}px ${p.font}`
  const w = ctx.measureText(label).width + 14 * px, h = 20 * px
  rounded(ctx, x, y, w, h, h / 2)
  ctx.fillStyle = `hsl(${hue} 62% 46%)`
  ctx.fill()
  ctx.fillStyle = "#ffffff"
  ctx.textAlign = "left"; ctx.textBaseline = "middle"
  ctx.fillText(label, x + 7 * px, y + h / 2 + 0.5 * px)
}

interface Scope { shapes: ReadonlyMap<string, BoardElement>; routes: BoardRoutes | undefined; router: Router }

/** The route of a connector: the one the scene drew (merging included), else routed alone. */
const routeOf = (s: Scope, el: BoardElement) => s.routes?.routes.get(el.id) ?? s.router.one(el, s.shapes).routes.get(el.id)

/** The outline of an element, following its shape (a connector is its whole path); `g` grows a shape outward by that many world units. Strokes are set by the caller. */
const outline = (ctx: Ctx, el: BoardElement, s: Scope, g: number): void => {
  if (el.type === "arrow") return // a selected connector keeps its own colour: its handles and the label box mark it (`connectorHandles`)
  const kind = shapeKindOf(el) ?? "rect"
  const r = radiusOf(el)
  if (g === 0) trace(ctx, shapePath(kind, el.w, el.h, r), el.x, el.y)
  else trace(ctx, SHAPES[kind].path(el.w + 2 * g, el.h + 2 * g, r + g), el.x - g, el.y - g)
  ctx.stroke()
}

const square = (ctx: Ctx, c: { x: number; y: number }, half: number, r: number): void => { rounded(ctx, c.x - half, c.y - half, half * 2, half * 2, r) }

/** Selection, handles, marquee, the shape being drawn, agent work rings and other people's cursors. */
export const drawOverlay = (ctx: Ctx, board: Board, o: Overlay, v: Viewport, size: { w: number; h: number }, dpr: number, p: Palette, routes?: BoardRoutes, router: Router = shared): void => {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, size.w * dpr, size.h * dpr)
  ctx.setTransform(dpr * v.zoom, 0, 0, dpr * v.zoom, dpr * v.panX, dpr * v.panY)
  const shapes = byId(board)
  const scope: Scope = { shapes, routes, router }
  const px = 1 / v.zoom
  ctx.lineJoin = "round"; ctx.lineCap = "round"
  // Other people's selections, in their colour.
  for (const r of o.remote) {
    ctx.strokeStyle = `hsl(${r.hue} 62% 56%)`
    ctx.lineWidth = 1.5 * px
    for (const id of r.ids) { const el = shapes.get(id); if (el) outline(ctx, el, scope, 2 * px) }
  }
  const hovered = o.hoverFrame && !o.selection.has(o.hoverFrame) ? shapes.get(o.hoverFrame) : undefined
  if (hovered) { ctx.strokeStyle = p.accent; ctx.lineWidth = 1.5 * px; ctx.globalAlpha = 0.6; outline(ctx, hovered, scope, 0); ctx.globalAlpha = 1 }
  // My selection: a crisp 1.5 px accent outline; a group also gets one box around everything.
  ctx.strokeStyle = p.accent
  ctx.lineWidth = 1.5 * px
  const chosen = [...o.selection].flatMap((id) => { const el = shapes.get(id); return el ? [el] : [] })
  if (chosen.length > 1) ctx.globalAlpha = 0.4
  for (const el of chosen) outline(ctx, el, scope, 0)
  ctx.globalAlpha = 1
  if (chosen.length > 1) {
    const all = union(chosen.flatMap((el) => { const b = boundsOf(el, shapes); return b ? [b] : [] }))
    if (all) { rounded(ctx, all.x - 6 * px, all.y - 6 * px, all.w + 12 * px, all.h + 12 * px, 6 * px); ctx.stroke() }
  }
  if (chosen.length === 1 && chosen[0]!.type === "arrow") connectorHandles(ctx, routeOf(scope, chosen[0]!), chosen[0]!, p, px, v.zoom)
  if (o.handles) {
    // Square white handles with an accent edge, the same size on screen at any zoom.
    ctx.fillStyle = p.handle
    ctx.lineWidth = 1.5 * px
    for (const h of HANDLE_IDS) { square(ctx, handlePoint(o.handles, h), 4 * px, 1.5 * px); ctx.fill(); ctx.stroke() }
  }
  if (o.plus) {
    // Round "+" buttons just outside each side: accent disc, white cross.
    for (const side of PLUS_SIDES) {
      const c = plusPoint(o.plus, side, v.zoom)
      ctx.beginPath(); ctx.arc(c.x, c.y, 6.5 * px, 0, Math.PI * 2)
      ctx.fillStyle = p.accent; ctx.fill()
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.5 * px
      ctx.beginPath(); ctx.moveTo(c.x - 3 * px, c.y); ctx.lineTo(c.x + 3 * px, c.y); ctx.moveTo(c.x, c.y - 3 * px); ctx.lineTo(c.x, c.y + 3 * px); ctx.stroke()
    }
  }
  if (o.anchor) drawAnchor(ctx, o.anchor, p, px)
  if (o.marquee) {
    ctx.fillStyle = p.accentSoft
    ctx.fillRect(o.marquee.x, o.marquee.y, o.marquee.w, o.marquee.h)
    ctx.strokeStyle = p.accent
    ctx.lineWidth = px
    ctx.strokeRect(o.marquee.x, o.marquee.y, o.marquee.w, o.marquee.h)
  }
  for (const el of [o.ghost, o.placement]) {
    if (!el) continue
    ctx.globalAlpha = GHOST_ALPHA
    const all = new Map([...shapes, [el.id, el]])
    DRAWERS[el.type]({ ctx, p, zoom: v.zoom, textPx: textPxFor(1), dpr, shapes: all, routes: router.one(el, all) }, el)
    ctx.globalAlpha = 1
  }
  if (o.guides) drawGuides(ctx, o.guides, v, p)
  for (const w of o.working) {
    const el = shapes.get(w.id)
    const b = el && boundsOf(el, shapes)
    if (!b || el.type === "arrow") continue
    ctx.strokeStyle = `hsl(${w.hue} 62% 56%)`
    ctx.lineWidth = 2 * px
    ctx.setLineDash([7 * px, 5 * px])
    rounded(ctx, b.x - 8 * px, b.y - 8 * px, b.w + 16 * px, b.h + 16 * px, 12 * px)
    ctx.stroke()
    ctx.setLineDash([])
    chip(ctx, p, w.label, b.x - 8 * px, b.y - 34 * px, w.hue, px)
  }
  if (o.pins?.length) drawPins(ctx, pinsOf(o.pins, shapes, v.zoom, visibleRect(v, size.w, size.h), o.activePin), o.activePin ?? null, p, px)
  for (const c of o.cursors) {
    // A pointer arrow with a white edge so it reads on any note, and the name in a pill beside it.
    ctx.beginPath()
    ctx.moveTo(c.x, c.y); ctx.lineTo(c.x + 4 * px, c.y + 16 * px); ctx.lineTo(c.x + 8 * px, c.y + 11.5 * px); ctx.lineTo(c.x + 14 * px, c.y + 11 * px); ctx.closePath()
    ctx.fillStyle = `hsl(${c.hue} 62% 52%)`
    ctx.fill()
    ctx.strokeStyle = "#ffffff"
    ctx.lineWidth = 1.25 * px
    ctx.stroke()
    chip(ctx, p, c.name, c.x + 12 * px, c.y + 16 * px, c.hue, px)
  }
}

/** The bubble of a pin: a circle whose bottom left corner is square, so it points at what it comments on. */
const bubble = (ctx: Ctx, c: { x: number; y: number }, r: number): void => {
  ctx.beginPath()
  ctx.moveTo(c.x - r, c.y + r)
  ctx.lineTo(c.x - r, c.y)
  ctx.arc(c.x, c.y, r, Math.PI, Math.PI * 2.5)
  ctx.closePath()
}

/** Comment pins, on top of the selection: accent when open, dim when resolved, a light ring on the active one, the reply count in a small badge. */
const drawPins = (ctx: Ctx, pins: readonly Pin[], active: string | null, p: Palette, px: number): void => {
  for (const pin of pins) {
    const on = pin.id === active
    const r = PIN_R * px * (on ? 1.1 : 1)
    const c = pin.at
    const dim = pin.resolved || pin.orphan
    ctx.globalAlpha = dim && !on ? 0.55 : 1
    bubble(ctx, c, r)
    ctx.fillStyle = dim ? p.surface : p.accent
    ctx.fill()
    ctx.strokeStyle = on ? p.text : dim ? p.muted : p.bg
    ctx.lineWidth = (on ? 2 : 1.5) * px
    if (pin.orphan) ctx.setLineDash([3 * px, 3 * px]) // dashed: its target is gone
    ctx.stroke()
    ctx.setLineDash([])
    // Two short lines: a comment.
    ctx.strokeStyle = dim ? p.muted : "#ffffff"
    ctx.lineWidth = 1.75 * px
    ctx.beginPath(); ctx.moveTo(c.x - 4.5 * px, c.y - 2 * px); ctx.lineTo(c.x + 4.5 * px, c.y - 2 * px); ctx.moveTo(c.x - 4.5 * px, c.y + 2 * px); ctx.lineTo(c.x + 1.5 * px, c.y + 2 * px); ctx.stroke()
    if (pin.replies > 0) {
      const b = { x: c.x + r * 0.8, y: c.y + r * 0.8 }
      ctx.beginPath(); ctx.arc(b.x, b.y, 7 * px, 0, Math.PI * 2)
      ctx.fillStyle = p.surface; ctx.fill()
      ctx.strokeStyle = p.accent; ctx.lineWidth = 1.25 * px; ctx.stroke()
      ctx.fillStyle = p.text
      ctx.font = `700 ${9 * px}px ${p.font}`
      ctx.textAlign = "center"; ctx.textBaseline = "middle"
      ctx.fillText(pin.replies > 9 ? "9+" : String(pin.replies), b.x, b.y + 0.5 * px)
    }
    ctx.globalAlpha = 1
  }
}

/** Pill size (screen px) per slide axis of a path handle: along the segment long, across it short; the curve's is a round knob. */
const PILL: Readonly<Record<PathHandle["axis"], readonly [number, number]>> = { x: [6, 18], y: [18, 6], curve: [10, 10] }
/** The soft ring around a selected connector, in screen px beyond the line's own width, and its opacity. */
const HALO = { extra: 7, alpha: 0.22 }

/** The editing marks of a selected connector: a soft accent halo along the path, a white round handle with an accent ring at each end, and an accent pill with a light ring on each long enough segment (it slides across the segment). */
const connectorHandles = (ctx: Ctx, r: ReturnType<typeof routeOf>, el: BoardElement, p: Palette, px: number, zoom: number): void => {
  if (!r) return
  ctx.save()
  ctx.strokeStyle = p.accent
  ctx.globalAlpha = HALO.alpha
  ctx.lineWidth = STROKE_WIDTH.arrow[resolveStyle(el).strokeWidth] + HALO.extra * px
  trace(ctx, pathOf(r))
  ctx.stroke()
  ctx.restore()
  if (el.text) { const b = labelBox(ctx, p, el, r.labelAt); ctx.strokeStyle = p.accent; ctx.lineWidth = 1.75 * px; ctx.strokeRect(b.x, b.y, b.w, b.h) }
  ctx.fillStyle = p.handle
  ctx.strokeStyle = p.accent
  ctx.lineWidth = 1.75 * px
  for (const q of [r.points[0]!, r.points.at(-1)!]) { ctx.beginPath(); ctx.arc(q.x, q.y, 5 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke() }
  ctx.fillStyle = p.accent
  ctx.strokeStyle = p.handle
  ctx.lineWidth = 1.5 * px
  for (const s of pathHandles(r, zoom)) {
    const [w, h] = PILL[s.axis]
    rounded(ctx, s.at.x - (w / 2) * px, s.at.y - (h / 2) * px, w * px, h * px, (Math.min(w, h) / 2) * px)
    ctx.fill(); ctx.stroke()
  }
}

const SIDE_MID: Readonly<Record<Anchor["side"], readonly [number, number]>> = { top: [0.5, 0], right: [1, 0.5], bottom: [0.5, 1], left: [0, 0.5] }

/** The glue target of a dragged connector end: the item outlined softly and a bar along the side that takes the end. */
const drawAnchor = (ctx: Ctx, a: Anchor, p: Palette, px: number): void => {
  const { box: b, side } = a
  ctx.strokeStyle = p.accent
  ctx.lineWidth = 1.5 * px
  ctx.globalAlpha = 0.45
  rounded(ctx, b.x - 3 * px, b.y - 3 * px, b.w + 6 * px, b.h + 6 * px, 6 * px)
  ctx.stroke()
  ctx.globalAlpha = 1
  const horizontal = side === "top" || side === "bottom"
  const [fx, fy] = SIDE_MID[side]
  const c = { x: b.x + b.w * fx, y: b.y + b.h * fy }
  const half = Math.min((horizontal ? b.w : b.h) / 2, 28 * px)
  ctx.lineWidth = 3 * px
  ctx.beginPath()
  ctx.moveTo(c.x - (horizontal ? half : 0), c.y - (horizontal ? 0 : half))
  ctx.lineTo(c.x + (horizontal ? half : 0), c.y + (horizontal ? 0 : half))
  ctx.stroke()
}
