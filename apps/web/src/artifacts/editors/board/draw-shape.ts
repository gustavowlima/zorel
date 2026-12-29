// Bodies: notes, shapes (the 12-kind table, fill / outline / dash / corner / text), frames, freehand and images. One
// geometry (board-core `SHAPES`) for every shape kind; a drawer here only decides colours, weights and what is drawn on top.
import { type BoardElement, CORNER_RADIUS, fixedPxOf, type PathCmd, resolveStyle, shapeKindOf } from "@zorel/board-core"
import { frameTab } from "./frame-tab"
import { DETAIL_ZOOM } from "./viewport"
import { type Env, HIGHLIGHT, readable, rounded, stroke, strokeLine, SUBTLE, SHADOW_ZOOM, weightOf } from "./draw-base"
import { drawAuthor, drawText, familyOf, TEXT_LINE_ALPHA, textInkOf, textLine, weightFor } from "./draw-text"
import { shapePath, trace } from "./path-cache"

const IMAGE_R = 10
// Placeholder words are drawn on a canvas, outside React; they are the same in every language on purpose (a glyph, not a sentence).
const IMAGE_LOADING = "…"

/** Types whose radius is fixed by the renderer, not by `corner` (a picture always rounds its corners). */
const FIXED_RADIUS: Readonly<Partial<Record<BoardElement["type"], number>>> = { image: IMAGE_R }
/** The corner radius of an element: its type's radius unless `corner` is `sharp`. */
export const radiusOf = (el: Pick<BoardElement, "type" | "style">): number => FIXED_RADIUS[el.type] ?? (resolveStyle(el).corner === "sharp" ? 0 : CORNER_RADIUS[el.type])

/** The first closed subpath: the body of a shape whose table path adds an open detail line (the cylinder's front rim). A non-zero fill of the whole path would punch that rim's lens out of the body. */
const bodyOf = (cmds: PathCmd[]): PathCmd[] => {
  const end = cmds.findIndex((c) => c[0] === "Z")
  return end >= 0 && end < cmds.length - 1 ? cmds.slice(0, end + 1) : cmds
}

/** Fills and outlines a box element by its style (fill mode, outline colour / weight / dash); `cmds` is its path at (x, y). */
const paint = (e: Env, el: BoardElement, cmds: PathCmd[]): void => {
  const { ctx, p } = e
  const st = resolveStyle(el)
  const sw = p.swatch(el.style.color)
  if (st.fill !== "none") {
    const body = bodyOf(cmds)
    if (body !== cmds) trace(ctx, body, el.x, el.y)
    ctx.globalAlpha = st.fill === "subtle" ? SUBTLE : 1
    ctx.fillStyle = st.fill === "subtle" ? sw.edge : sw.fill
    ctx.fill()
    ctx.globalAlpha = 1
    if (body !== cmds) trace(ctx, cmds, el.x, el.y)
  }
  if (st.strokeStyle === "none") return
  const w = stroke(e.zoom, weightOf(el), 1.25)
  ctx.strokeStyle = st.stroke === "auto" ? sw.edge : p.swatch(st.stroke).fill
  ctx.lineJoin = "round"
  strokeLine(ctx, st.strokeStyle, w, e.zoom)
}

/** Colour of the text on an element: the colour itself for free text, the swatch ink on a solid fill, the theme text colour where the canvas shows through. */
const inkOf = (e: Env, el: BoardElement): string => (el.type === "text" ? e.p.stroke(el.style.color) : resolveStyle(el).fill === "solid" ? e.p.ink(el.style.color) : e.p.text)

/** The soft shadow of a sticky note: two offset rounded fills, no blur filter (cheap at thousands of notes). */
const lift = (e: Env, el: BoardElement, r: number): void => {
  if (e.zoom < SHADOW_ZOOM) return
  const { ctx } = e
  const k = Math.min(1, 1 / e.zoom) // offsets stay a few screen pixels when zoomed in instead of growing into a slab
  ctx.fillStyle = "rgba(0,0,0,0.16)"
  rounded(ctx, el.x - k, el.y + 5 * k, el.w + 2 * k, el.h + 2 * k, r + 2 * k); ctx.fill()
  ctx.fillStyle = "rgba(0,0,0,0.3)"
  rounded(ctx, el.x, el.y + 2 * k, el.w, el.h, r); ctx.fill()
}

/** A note or a shape: the table path, painted, then its text. */
export const drawBody = (e: Env, el: BoardElement): void => {
  const kind = shapeKindOf(el) ?? "rect"
  const r = radiusOf(el)
  if (el.type === "note") lift(e, el, r)
  const cmds = shapePath(kind, el.w, el.h, r)
  trace(e.ctx, cmds, el.x, el.y)
  paint(e, el, cmds)
  const ink = inkOf(e, el)
  drawText(e, el, ink)
  drawAuthor(e, el, ink)
}

/** Title of a frame, above its top-left corner and clipped to its width: a pill near 100%, the bare words zoomed out. */
const drawFrameTab = (e: Env, el: BoardElement): void => {
  if (!el.text) return
  const { ctx, p, zoom, index, shapes } = e
  const { box, px, s, pill, pad } = frameTab(el, zoom, index && { index, shapes })
  const [x, y, room, h] = [box.x, box.y, box.w, box.h]
  if (!pill && !readable(e, px)) {
    ctx.fillStyle = textInkOf(el, p, p.text)
    ctx.globalAlpha = TEXT_LINE_ALPHA
    textLine(ctx, "left", x, y + h / 2, el.text.length, px, room)
    ctx.globalAlpha = 1
    return
  }
  ctx.font = `${weightFor(el)} ${px}px ${familyOf(el, p)}`
  let label = el.text
  const measured = ctx.measureText(label).width
  if (measured + 2 * pad > room) label = `${label.slice(0, Math.max(1, Math.floor(label.length * (room - 2 * pad) / measured) - 1))}…`
  if (pill) {
    rounded(ctx, x, y, Math.min(room, ctx.measureText(label).width + 2 * pad), h, h / 2)
    ctx.fillStyle = p.surface
    ctx.fill()
    ctx.strokeStyle = p.line
    ctx.lineWidth = 1 / zoom
    ctx.stroke()
  }
  ctx.fillStyle = textInkOf(el, p, p.text)
  ctx.textAlign = "left"; ctx.textBaseline = "middle"
  ctx.fillText(label, x + pad, y + h / 2 + 0.5 * s)
}

/** A frame: tinted by its colour (neutral by default), `fill` solid / subtle / none, outline from the stroke tokens. */
export const drawFrame = (e: Env, el: BoardElement): void => {
  const { ctx, p } = e
  const st = resolveStyle(el)
  const neutral = el.style.color === "default"
  const sw = p.swatch(el.style.color)
  trace(ctx, shapePath("rect", el.w, el.h, radiusOf(el)), el.x, el.y) // the table path, as the SVG export draws it
  if (st.fill !== "none") {
    // Neutral subtle keeps the token tint of the surface; a colour tints the canvas at 8 %.
    ctx.globalAlpha = st.fill === "subtle" && !neutral ? 0.08 : 1
    ctx.fillStyle = st.fill === "solid" ? (neutral ? p.surface : sw.fill) : neutral ? p.frameFill : sw.fill
    ctx.fill()
    ctx.globalAlpha = 1
  }
  if (st.strokeStyle !== "none") {
    const w = stroke(e.zoom, weightOf(el), 1.25)
    ctx.strokeStyle = neutral ? p.line : sw.edge
    strokeLine(ctx, st.strokeStyle, w, e.zoom)
  }
  drawFrameTab(e, el)
}

/** The pencil: colour and weight from the style; `fill: subtle` makes it a highlighter (wide, translucent). */
export const drawFreehand = (e: Env, el: BoardElement): void => {
  const pts = el.points ?? []
  if (pts.length < 4) return
  const { ctx, p } = e
  const hl = resolveStyle(el).fill === "subtle"
  ctx.strokeStyle = hl ? p.highlight(el.style.color) : p.stroke(el.style.color)
  ctx.lineWidth = stroke(e.zoom, weightOf(el) * (hl ? 3 : 1), 1.5)
  ctx.lineJoin = "round"; ctx.lineCap = "round"
  if (hl) ctx.globalAlpha = HIGHLIGHT
  ctx.beginPath()
  // Level of detail: far out, every other point is enough. Quadratic curves through the midpoints keep the line smooth.
  const skip = e.zoom < DETAIL_ZOOM ? 4 : 2
  const at = (i: number): [number, number] => [el.x + pts[i]!, el.y + pts[i + 1]!]
  ctx.moveTo(...at(0))
  let last = 0
  for (let i = skip; i < pts.length - 2; i += skip) {
    const [x, y] = at(i), [nx, ny] = at(Math.min(i + skip, pts.length - 2))
    ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2)
    last = i
  }
  ctx.lineTo(...at(Math.max(last, pts.length - 2)))
  ctx.stroke()
  ctx.globalAlpha = 1
}

/** A picture that cannot be shown: a small muted picture glyph (frame, sun, hill) centred in its box, not an error colour. */
const brokenMark = (e: Env, el: BoardElement): void => {
  const { ctx, p } = e
  const u = Math.min(el.w, el.h, 96) / 3
  const [cx, cy] = [el.x + el.w / 2, el.y + el.h / 2]
  ctx.strokeStyle = p.muted
  ctx.lineWidth = stroke(e.zoom, 1.5)
  ctx.lineJoin = "round"; ctx.lineCap = "round"
  rounded(ctx, cx - u, cy - u * 0.75, u * 2, u * 1.5, u * 0.18)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(cx - u, cy + u * 0.75)
  ctx.lineTo(cx - u * 0.3, cy)
  ctx.lineTo(cx + u * 0.2, cy + u * 0.45)
  ctx.lineTo(cx + u * 0.5, cy + u * 0.15)
  ctx.lineTo(cx + u, cy + u * 0.75)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(cx + u * 0.45, cy - u * 0.3, u * 0.17, 0, Math.PI * 2)
  ctx.stroke()
}

/** The thumbnail when it is loaded; otherwise a plain box that says why (loading, failed, or still uploading). */
export const drawImage = (e: Env, el: BoardElement): void => {
  const bitmap = el.artifactId ? e.images?.bitmap(el.artifactId, el.w * e.zoom * e.dpr) : null
  const { ctx, p } = e
  if (bitmap) {
    rounded(ctx, el.x, el.y, el.w, el.h, IMAGE_R)
    ctx.save()
    ctx.clip()
    ctx.drawImage(bitmap, el.x, el.y, el.w, el.h)
    ctx.restore()
    ctx.strokeStyle = p.line
    ctx.lineWidth = stroke(e.zoom, 1, 1)
    ctx.stroke() // the rounded path is still current: a clip does not consume it
    return
  }
  rounded(ctx, el.x, el.y, el.w, el.h, IMAGE_R)
  ctx.fillStyle = p.swatch("default").fill
  ctx.fill()
  ctx.strokeStyle = p.swatch("default").edge
  ctx.lineWidth = stroke(e.zoom, 2, 1.25)
  ctx.stroke()
  if (el.artifactId && e.images?.failed(el.artifactId)) {
    brokenMark(e, el)
    return
  }
  drawText(e, { ...el, text: el.text || IMAGE_LOADING }, p.muted)
}
