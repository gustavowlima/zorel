// An embed element on the canvas: a card (title bar with the kind glyph, then the body). The body is the resolved preview picture
// when it is ready, otherwise the state in words (loading, no access with a lock, source gone, unreachable). The card is drawn by
// the same code for every state and never throws: a state it does not know falls back to "unreachable".
import type { BoardElement } from "@zorel/board-core"
import type { ResolvedSnapshot } from "../../shared/embed"
import { m as embedMessages } from "../../shared/embed/messages"
import { type Ctx, type Env, rounded, stroke } from "./draw-base"
import { DETAIL_ZOOM } from "./viewport"

const BAR = 32
const PAD = 10
const GLYPH = 14
const RADIUS = 10

type Glyph = (ctx: Ctx, x: number, y: number, s: number) => void
const line = (ctx: Ctx, pts: ReadonlyArray<readonly [number, number]>): void => { ctx.beginPath(); for (const [i, [a, b]] of pts.entries()) { if (i) ctx.lineTo(a, b); else ctx.moveTo(a, b) } ctx.stroke() }
/** Kind glyphs, drawn as outlines in `s` units from (x, y): a page with lines, a grid, boxes joined, a plain card. */
const GLYPHS: Readonly<Record<string, Glyph>> = {
  document: (c, x, y, s) => { rounded(c, x + s * 0.15, y, s * 0.7, s, s * 0.1); c.stroke(); line(c, [[x + s * 0.3, y + s * 0.35], [x + s * 0.7, y + s * 0.35]]); line(c, [[x + s * 0.3, y + s * 0.6], [x + s * 0.7, y + s * 0.6]]) },
  sheet: (c, x, y, s) => { rounded(c, x, y + s * 0.1, s, s * 0.8, s * 0.1); c.stroke(); line(c, [[x, y + s * 0.5], [x + s, y + s * 0.5]]); line(c, [[x + s * 0.4, y + s * 0.1], [x + s * 0.4, y + s * 0.9]]) },
  board: (c, x, y, s) => { rounded(c, x, y + s * 0.1, s * 0.42, s * 0.35, s * 0.08); c.stroke(); rounded(c, x + s * 0.58, y + s * 0.55, s * 0.42, s * 0.35, s * 0.08); c.stroke(); line(c, [[x + s * 0.42, y + s * 0.28], [x + s * 0.79, y + s * 0.28], [x + s * 0.79, y + s * 0.55]]) },
  lock: (c, x, y, s) => { rounded(c, x + s * 0.15, y + s * 0.45, s * 0.7, s * 0.5, s * 0.1); c.stroke(); c.beginPath(); c.arc(x + s / 2, y + s * 0.45, s * 0.26, Math.PI, 0); c.stroke() },
  card: (c, x, y, s) => { rounded(c, x, y + s * 0.1, s, s * 0.8, s * 0.12); c.stroke() }
}
const glyphOf = (kind: string | undefined): Glyph => GLYPHS[kind ?? ""] ?? GLYPHS.card!

/** What the body says when there is no picture: the message key of each state (a dictionary, no chain on the state). */
const STATE_TEXT: Readonly<Record<string, Parameters<typeof embedMessages>[0]>> = {
  loading: "loading", denied: "denied", not_found: "notFound", unreachable: "unreachable", unsupported_origin: "unsupportedOrigin"
}
/** States whose body is a lock rather than plain text. */
const LOCKED = new Set(["denied"])

const statement = (snap: ResolvedSnapshot): string => {
  if (snap.state === "not_found" && snap.resolved?.inTrash) return embedMessages("inTrash")
  return embedMessages(STATE_TEXT[snap.state] ?? "unreachable")
}

/** The title cut to `room` world px with an ellipsis. */
const fitted = (ctx: Ctx, text: string, room: number): string => {
  if (ctx.measureText(text).width <= room) return text
  let end = text.length
  while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > room) end--
  return `${text.slice(0, end)}…`
}

const centred = (ctx: Ctx, el: BoardElement, size: number, text: string, color: string, y: number): void => {
  ctx.font = `500 ${size}px system-ui, sans-serif`
  ctx.fillStyle = color
  ctx.textAlign = "center"; ctx.textBaseline = "middle"
  ctx.fillText(fitted(ctx, text, el.w - 2 * PAD), el.x + el.w / 2, y)
}

/** A document reads like a page: it fills the body's width from the top and is cut at the bottom. Anything else is fitted whole. */
const drawPreview = (ctx: Ctx, image: CanvasImageSource, box: { x: number; y: number; w: number; h: number }, page: boolean): void => {
  const iw = Number((image as { width?: number }).width) || box.w, ih = Number((image as { height?: number }).height) || box.h
  if (page) {
    const k = box.w / iw
    ctx.save(); ctx.beginPath(); ctx.rect(box.x, box.y, box.w, box.h); ctx.clip()
    ctx.drawImage(image, box.x, box.y, iw * k, ih * k)
    ctx.restore()
    return
  }
  const k = Math.min(box.w / iw, box.h / ih)
  const [w, h] = [iw * k, ih * k]
  ctx.drawImage(image, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h)
}

export const drawEmbed = (e: Env, el: BoardElement): void => {
  const { ctx, p } = e
  const r = Math.min(RADIUS, el.w / 2, el.h / 2)
  rounded(ctx, el.x, el.y, el.w, el.h, r)
  ctx.fillStyle = p.surface
  ctx.fill()
  ctx.strokeStyle = p.line
  ctx.lineWidth = stroke(e.zoom, 1, 1)
  ctx.stroke()
  if (e.zoom < DETAIL_ZOOM || !el.ref) return // far out only the card's box is worth drawing
  const snap = e.embeds?.snapshot(el.ref) ?? { state: "loading" as const }
  const ok = snap.state === "ok"
  const page = snap.resolved?.kind === "doc"
  const bar = Math.min(BAR, el.h)
  // Title bar: kind glyph, then the title (a source without access has none to show).
  ctx.save()
  rounded(ctx, el.x, el.y, el.w, el.h, r)
  ctx.clip()
  ctx.strokeStyle = p.muted
  ctx.lineWidth = stroke(e.zoom, 1.25)
  ctx.lineJoin = "round"; ctx.lineCap = "round"
  glyphOf(ok ? snap.resolved?.kind : LOCKED.has(snap.state) ? "lock" : undefined)(ctx, el.x + PAD, el.y + (bar - GLYPH) / 2, GLYPH)
  ctx.font = "600 13px system-ui, sans-serif"
  ctx.fillStyle = p.text
  ctx.textAlign = "left"; ctx.textBaseline = "middle"
  const title = ok ? (snap.resolved?.title || embedMessages("untitled")) : statement(snap)
  ctx.fillText(fitted(ctx, title, el.w - 3 * PAD - GLYPH), el.x + 2 * PAD + GLYPH, el.y + bar / 2 + 0.5)
  ctx.beginPath(); ctx.moveTo(el.x, el.y + bar); ctx.lineTo(el.x + el.w, el.y + bar); ctx.strokeStyle = p.line; ctx.stroke()
  const body = { x: el.x + PAD, y: el.y + bar + PAD, w: el.w - 2 * PAD, h: el.h - bar - 2 * PAD }
  if (body.w > 8 && body.h > 8) {
    const image = ok && el.ref ? e.embeds?.preview(el.ref) : null
    if (image) {
      try { drawPreview(ctx, image, page ? { x: el.x, y: el.y + bar, w: el.w, h: el.h - bar } : body, page) } catch { /* a preview that cannot be drawn leaves the card empty */ }
    } else if (LOCKED.has(snap.state)) {
      ctx.strokeStyle = p.muted
      ctx.lineWidth = stroke(e.zoom, 1.5)
      GLYPHS.lock!(ctx, el.x + el.w / 2 - 14, body.y + body.h / 2 - 20, 28)
    } else if (!ok) {
      centred(ctx, el, 13, statement(snap), p.muted, body.y + body.h / 2)
    }
  }
  ctx.restore()
}
