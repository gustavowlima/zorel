// Connectors: the routed path (straight, elbow with rounded corners, curved), heads from the shared geometry table (merged
// heads draw once, decided by the router), line weight / colour / dash, and the pill label on the path.
import { type BoardElement, fixedPxOf, HEAD_SIZE, headShape, type PathCmd, resolveStyle, type RouteResult, routePath, STROKE_WIDTH } from "@zorel/board-core"
import { type Ctx, type Env, rounded, SHADOW_ZOOM, setDash, stroke } from "./draw-base"
import { familyOf, textInkOf, weightFor } from "./draw-text"
import { trace } from "./path-cache"
import { DETAIL_ZOOM } from "./viewport"

const MIN_HEAD_PX = 8
const CHIP = { h: 22, r: 11, font: 12, pad: 8 }

// `routePath` allocates; a route object is stable while the connector does not move (the route cache), so its path is kept with it.
const pathCache = new WeakMap<RouteResult, PathCmd[]>()
export const pathOf = (r: RouteResult): PathCmd[] => {
  let hit = pathCache.get(r)
  if (!hit) { hit = routePath(r); pathCache.set(r, hit) }
  return hit
}

const chipWidth = (ctx: Ctx, text: string): number => ctx.measureText(text).width + CHIP.pad * 2

/** Sets the label font and returns the label's box (centred on `at`). */
export const labelBox = (ctx: Ctx, p: Env["p"], el: BoardElement, at: { x: number; y: number }) => {
  const px = fixedPxOf(el) ?? CHIP.font
  const h = Math.max(CHIP.h, px + 10)
  ctx.font = `${weightFor(el)} ${px}px ${familyOf(el, p)}`
  const w = chipWidth(ctx, el.text)
  return { x: at.x - w / 2, y: at.y - h / 2, w, h }
}

const label = (e: Env, el: BoardElement, at: { x: number; y: number }): void => {
  const { ctx, p } = e
  const { w, h } = labelBox(ctx, p, el, at)
  // `fill: none` puts the label straight on the line, with no chip.
  if (resolveStyle(el).fill !== "none") {
    rounded(ctx, at.x - w / 2, at.y - h / 2, w, h, h / 2)
    ctx.fillStyle = p.surface
    ctx.fill()
    ctx.strokeStyle = p.line
    ctx.lineWidth = stroke(e.zoom, 1, 1)
    ctx.setLineDash([])
    ctx.stroke()
  }
  ctx.fillStyle = textInkOf(el, p, p.text)
  ctx.textAlign = "center"; ctx.textBaseline = "middle"
  ctx.fillText(el.text, at.x, at.y + 0.5)
}

export const drawArrow = (e: Env, el: BoardElement): void => {
  const r = e.routes.routes.get(el.id)
  if (!r) return
  const { ctx, p } = e
  const st = resolveStyle(el)
  const color = p.stroke(el.style.color)
  const w = stroke(e.zoom, STROKE_WIDTH.arrow[st.strokeWidth], 1.5)
  ctx.strokeStyle = color
  ctx.lineWidth = w
  ctx.lineCap = "round"; ctx.lineJoin = "round"
  setDash(ctx, st.strokeStyle, w, e.zoom)
  // A labelled connector is cut around its text (the line never runs through it).
  const showLabel = !!el.text && e.zoom >= DETAIL_ZOOM
  ctx.save()
  if (showLabel) {
    const b = labelBox(ctx, p, el, r.labelAt), big = 1e7
    ctx.beginPath(); ctx.rect(-big, -big, 2 * big, 2 * big); ctx.rect(b.x, b.y, b.w, b.h)
    ctx.clip("evenodd")
  }
  trace(ctx, pathOf(r))
  ctx.stroke()
  ctx.restore()
  ctx.setLineDash([])
  // Heads are always solid lines: round joins, the line colour; a hollow head is filled with the canvas.
  const size = Math.max(HEAD_SIZE[st.strokeWidth], MIN_HEAD_PX / e.zoom)
  for (const [which, tip, dir, head] of [["start", r.points[0]!, r.headDir.start, el.startHead ?? "none"], ["end", r.points.at(-1)!, r.headDir.end, el.endHead ?? "open"]] as const) {
    if (!e.routes.heads[which].has(el.id)) continue
    // Far out a head is a plain filled triangle: cheaper and still reads.
    const h = headShape(e.zoom < SHADOW_ZOOM && head !== "none" ? "arrow" : head, tip, dir, size)
    if (!h) continue
    trace(ctx, h.path)
    if (h.fill !== "none") { ctx.fillStyle = h.fill === "solid" ? color : p.bg; ctx.fill() }
    ctx.stroke()
  }
  if (showLabel) label(e, el, r.labelAt)
}
