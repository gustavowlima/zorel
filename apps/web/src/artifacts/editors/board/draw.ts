// How each element type is drawn on a Canvas 2D context: one function per type in a table (no chain on the type), plus
// the scene and the overlay. Pure drawing: no DOM, no state beyond a text-measure cache. Works on any 2D context, so the
// frame cost can be measured with a recording one.
import { type Board, type BoardElement, byId, center, route } from "@zorel/board-core"
import type { ImageSource } from "./images"
import type { Palette } from "./palette"
import type { Overlay } from "./renderer"
import { DETAIL_ZOOM, type Viewport } from "./viewport"
import { HANDLE_IDS, handlePoint } from "./handles"

export type Ctx = CanvasRenderingContext2D
interface Env { ctx: Ctx; p: Palette; zoom: number; dpr: number; shapes: ReadonlyMap<string, BoardElement>; images?: ImageSource }

// Placeholder words are drawn on a canvas, outside React; they are the same in every language on purpose (a glyph, not a sentence).
const IMAGE_LOADING = "…"
const IMAGE_FAILED = "×"
const FONT_PX = 14
const LINE = 1.3
const PAD = 10

// Wrapped lines per (font, width, text): measuring is the slow part of drawing text, so it is done once per change.
const wrapCache = new Map<string, string[]>()
const wrap = (ctx: Ctx, text: string, width: number, font: string): string[] => {
  const key = `${font}|${Math.round(width)}|${text}`
  const hit = wrapCache.get(key)
  if (hit) return hit
  const lines: string[] = []
  for (const para of text.split("\n")) {
    let line = ""
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word
      if (line && ctx.measureText(next).width > width) { lines.push(line); line = word } else line = next
    }
    lines.push(line)
  }
  if (wrapCache.size > 4000) wrapCache.clear()
  wrapCache.set(key, lines)
  return lines
}

const text = (e: Env, el: BoardElement, ink: string, align: "center" | "left"): void => {
  if (!el.text) return
  const { ctx, p } = e
  if (e.zoom < DETAIL_ZOOM) {
    // Level of detail: a bar where the text would be.
    ctx.fillStyle = ink
    ctx.globalAlpha = 0.35
    ctx.fillRect(el.x + PAD, el.y + el.h / 2 - 3, Math.min(el.w - PAD * 2, el.text.length * 7), 6)
    ctx.globalAlpha = 1
    return
  }
  const font = `${FONT_PX}px ${p.font}`
  ctx.font = font
  const lines = wrap(ctx, el.text, el.w - PAD * 2, font)
  const step = FONT_PX * LINE
  const top = align === "center" ? el.y + (el.h - lines.length * step) / 2 : el.y + PAD
  ctx.fillStyle = ink
  ctx.textBaseline = "top"
  ctx.textAlign = align
  const x = align === "center" ? el.x + el.w / 2 : el.x + PAD
  for (const [i, l] of lines.entries()) if (top + i * step < el.y + el.h) ctx.fillText(l, x, top + i * step)
}

const rounded = (ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void => {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

const paint = (e: Env, el: BoardElement, path: () => void): void => {
  const { ctx, p } = e
  path()
  ctx.fillStyle = p.fill(el.style.color)
  ctx.fill()
  ctx.strokeStyle = p.line
  ctx.lineWidth = 1 / e.zoom
  ctx.stroke()
}

const DRAWERS: Readonly<Record<BoardElement["type"], (e: Env, el: BoardElement) => void>> = {
  note(e, el) {
    paint(e, el, () => rounded(e.ctx, el.x, el.y, el.w, el.h, 6))
    text(e, el, e.p.ink(el.style.color), "center")
  },
  text(e, el) {
    text(e, el, e.p.text, "left")
  },
  rect(e, el) {
    paint(e, el, () => rounded(e.ctx, el.x, el.y, el.w, el.h, 4))
    text(e, el, e.p.ink(el.style.color), "center")
  },
  ellipse(e, el) {
    paint(e, el, () => { e.ctx.beginPath(); e.ctx.ellipse(el.x + el.w / 2, el.y + el.h / 2, el.w / 2, el.h / 2, 0, 0, Math.PI * 2) })
    text(e, el, e.p.ink(el.style.color), "center")
  },
  diamond(e, el) {
    const c = center(el)
    paint(e, el, () => { const { ctx } = e; ctx.beginPath(); ctx.moveTo(c.x, el.y); ctx.lineTo(el.x + el.w, c.y); ctx.lineTo(c.x, el.y + el.h); ctx.lineTo(el.x, c.y); ctx.closePath() })
    text(e, el, e.p.ink(el.style.color), "center")
  },
  frame(e, el) {
    const { ctx, p } = e
    rounded(ctx, el.x, el.y, el.w, el.h, 8)
    ctx.fillStyle = p.frameFill
    ctx.fill()
    ctx.strokeStyle = p.line
    ctx.lineWidth = 1 / e.zoom
    ctx.stroke()
    if (el.text && e.zoom >= DETAIL_ZOOM) {
      ctx.font = `600 ${FONT_PX}px ${p.font}`
      ctx.fillStyle = p.muted
      ctx.textBaseline = "bottom"
      ctx.textAlign = "left"
      ctx.fillText(el.text, el.x + 4, el.y - 6)
    }
  },
  arrow(e, el) {
    const pts = route(el, e.shapes)
    if (!pts) return
    const [a, b] = pts as [{ x: number; y: number }, { x: number; y: number }]
    const { ctx, p } = e
    ctx.strokeStyle = p.text
    ctx.fillStyle = p.text
    ctx.lineWidth = 1.5 / e.zoom
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
    const angle = Math.atan2(b.y - a.y, b.x - a.x)
    const head = 10 / Math.max(e.zoom, 0.5)
    ctx.beginPath()
    ctx.moveTo(b.x, b.y)
    ctx.lineTo(b.x - head * Math.cos(angle - 0.4), b.y - head * Math.sin(angle - 0.4))
    ctx.lineTo(b.x - head * Math.cos(angle + 0.4), b.y - head * Math.sin(angle + 0.4))
    ctx.closePath(); ctx.fill()
    if (el.text && e.zoom >= DETAIL_ZOOM) {
      ctx.font = `${12}px ${p.font}`
      const w = ctx.measureText(el.text).width + 8
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2
      ctx.fillStyle = p.bg
      ctx.fillRect(mx - w / 2, my - 9, w, 18)
      ctx.fillStyle = p.muted
      ctx.textAlign = "center"; ctx.textBaseline = "middle"
      ctx.fillText(el.text, mx, my)
    }
  },
  freehand(e, el) {
    const pts = el.points ?? []
    if (pts.length < 4) return
    const { ctx, p } = e
    ctx.strokeStyle = el.style.color === "default" ? p.text : p.fill(el.style.color)
    ctx.lineWidth = 2 / Math.max(e.zoom, 0.5)
    ctx.lineJoin = "round"; ctx.lineCap = "round"
    ctx.beginPath()
    // Level of detail: far out, every other point is enough.
    const skip = e.zoom < DETAIL_ZOOM ? 4 : 2
    ctx.moveTo(el.x + pts[0]!, el.y + pts[1]!)
    for (let i = skip; i < pts.length; i += skip) ctx.lineTo(el.x + pts[i]!, el.y + pts[i + 1]!)
    ctx.stroke()
  },
  image(e, el) {
    // The thumbnail when it is loaded; otherwise a plain box that says why (loading, failed, or still uploading).
    const bitmap = el.artifactId ? e.images?.bitmap(el.artifactId, el.w * e.zoom * e.dpr) : null
    if (bitmap) {
      const { ctx } = e
      rounded(ctx, el.x, el.y, el.w, el.h, 4)
      ctx.save()
      ctx.clip()
      ctx.drawImage(bitmap, el.x, el.y, el.w, el.h)
      ctx.restore()
      ctx.strokeStyle = e.p.line
      ctx.lineWidth = 1 / e.zoom
      rounded(ctx, el.x, el.y, el.w, el.h, 4)
      ctx.stroke()
      return
    }
    paint(e, el, () => rounded(e.ctx, el.x, el.y, el.w, el.h, 4))
    const failed = !!el.artifactId && !!e.images?.failed(el.artifactId)
    text(e, { ...el, text: failed ? IMAGE_FAILED : el.text || IMAGE_LOADING }, failed ? e.p.danger : e.p.muted, "center")
  }
}

export interface SceneStats { drawn: number }

/** Draws the elements `ids` (already culled, in z order) under the viewport. The caller sized the canvas; `dpr` is its pixel ratio. */
export const drawScene = (ctx: Ctx, board: Board, ids: readonly string[], v: Viewport, size: { w: number; h: number }, dpr: number, p: Palette, images?: ImageSource): SceneStats => {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = p.bg
  ctx.fillRect(0, 0, size.w * dpr, size.h * dpr)
  ctx.setTransform(dpr * v.zoom, 0, 0, dpr * v.zoom, dpr * v.panX, dpr * v.panY)
  if (v.zoom >= 0.5) {
    // A dot grid: one small rect per dot, only while the dots are far enough apart to read.
    const step = 24
    ctx.fillStyle = p.dot
    const x0 = Math.floor(-v.panX / v.zoom / step) * step, y0 = Math.floor(-v.panY / v.zoom / step) * step
    for (let x = x0; x < x0 + size.w / v.zoom + step; x += step) for (let y = y0; y < y0 + size.h / v.zoom + step; y += step) ctx.fillRect(x, y, 1.5 / v.zoom, 1.5 / v.zoom)
  }
  const shapes = byId(board)
  const env: Env = { ctx, p, zoom: v.zoom, dpr, shapes, ...(images ? { images } : {}) }
  for (const id of ids) {
    const el = shapes.get(id)
    if (el) DRAWERS[el.type](env, el)
  }
  return { drawn: ids.length }
}

const box = (ctx: Ctx, r: { x: number; y: number; w: number; h: number }): void => { ctx.strokeRect(r.x, r.y, r.w, r.h) }

/** Selection, handles, marquee, the shape being drawn, agent work rings and other people's cursors. */
export const drawOverlay = (ctx: Ctx, board: Board, o: Overlay, v: Viewport, size: { w: number; h: number }, dpr: number, p: Palette): void => {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, size.w * dpr, size.h * dpr)
  ctx.setTransform(dpr * v.zoom, 0, 0, dpr * v.zoom, dpr * v.panX, dpr * v.panY)
  const shapes = byId(board)
  const px = 1 / v.zoom
  const bounds = (el: BoardElement) => (el.type === "arrow" ? null : { x: el.x, y: el.y, w: el.w, h: el.h })
  ctx.lineWidth = 2 * px
  ctx.strokeStyle = p.accent
  for (const id of o.selection) {
    const el = shapes.get(id)
    const b = el && bounds(el)
    if (b) box(ctx, b)
    else if (el) { const pts = route(el, shapes); if (pts) { ctx.beginPath(); ctx.moveTo(pts[0]!.x, pts[0]!.y); ctx.lineTo(pts[1]!.x, pts[1]!.y); ctx.stroke() } }
  }
  if (o.handles) {
    ctx.fillStyle = p.surface
    ctx.lineWidth = 1.5 * px
    for (const h of HANDLE_IDS) {
      const c = handlePoint(o.handles, h)
      ctx.beginPath(); ctx.rect(c.x - 5 * px, c.y - 5 * px, 10 * px, 10 * px); ctx.fill(); ctx.stroke()
    }
  }
  if (o.marquee) {
    ctx.fillStyle = p.accentSoft
    ctx.fillRect(o.marquee.x, o.marquee.y, o.marquee.w, o.marquee.h)
    ctx.lineWidth = px
    box(ctx, o.marquee)
  }
  if (o.ghost) {
    ctx.globalAlpha = 0.6
    const env: Env = { ctx, p, zoom: v.zoom, dpr, shapes: new Map([...shapes, [o.ghost.id, o.ghost]]) }
    DRAWERS[o.ghost.type](env, o.ghost)
    ctx.globalAlpha = 1
  }
  for (const w of o.working) {
    const el = shapes.get(w.id)
    const b = el && bounds(el)
    if (!b) continue
    ctx.strokeStyle = `hsl(${w.hue} 70% 60%)`
    ctx.lineWidth = 3 * px
    ctx.setLineDash([8 * px, 5 * px])
    box(ctx, { x: b.x - 6 * px, y: b.y - 6 * px, w: b.w + 12 * px, h: b.h + 12 * px })
    ctx.setLineDash([])
    ctx.font = `600 ${11 * px}px ${p.font}`
    ctx.fillStyle = `hsl(${w.hue} 70% 60%)`
    ctx.textAlign = "left"; ctx.textBaseline = "bottom"
    ctx.fillText(w.label, b.x - 6 * px, b.y - 10 * px)
  }
  for (const c of o.cursors) {
    const color = `hsl(${c.hue} 70% 60%)`
    ctx.fillStyle = color
    ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(c.x + 4 * px, c.y + 16 * px); ctx.lineTo(c.x + 10 * px, c.y + 11 * px); ctx.closePath(); ctx.fill()
    ctx.font = `600 ${11 * px}px ${p.font}`
    const w = ctx.measureText(c.name).width + 10 * px
    ctx.beginPath(); ctx.roundRect(c.x + 10 * px, c.y + 12 * px, w, 18 * px, 4 * px); ctx.fill()
    ctx.fillStyle = p.bg
    ctx.textAlign = "left"; ctx.textBaseline = "middle"
    ctx.fillText(c.name, c.x + 15 * px, c.y + 21 * px)
  }
}
