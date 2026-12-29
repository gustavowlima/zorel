// The preview of a board as SVG (spec 7.3): built over the same tables as the canvas (SHAPES paths, route + roundedPath, head
// geometry, stroke/font tokens), so preview and export cannot drift. Deterministic: no randomness, rounded numbers, no markers.
import { CORNER_RADIUS, WEIGHT_CSS, FONT_STACKS, fixedPxOf, radiusOf, resolveStyle, shapeKindOf, STROKE_WIDTH } from "./defaults"
import { boundsOf, byId, overlaps, union } from "./geometry"
import { HEAD_SIZE, headShape } from "./heads"
import { routeBoard } from "./merge"
import { parseColor, swatchOf, type Swatch } from "./palette"
import { pathToSvg, SHAPES } from "./shapes"
import { routePath } from "./route"
import type { Board, BoardElement, Rect } from "./types"

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const n = (v: number): string => String(Math.round(v * 100) / 100 + 0)
const INK = "#1F2937"
/**
 * What differs between the light picture (exports, diffs, embeds: a white page) and the dark one (a card preview: the canvas as the
 * editor draws it). The dark values mirror the app tokens the canvas reads (--color-bg-canvas, the raised default surface, the text
 * colour), which a server cannot read. Lines and text of `default` and `ink` follow `ink`, so they read on the dark canvas.
 */
interface Theme { ink: string; def: Swatch | null; canvas: string | null; embedFill: string; embedEdge: string; lineText: ReadonlySet<string> }
const LIGHT: Theme = { ink: INK, def: null, canvas: null, embedFill: "#FFFFFF", embedEdge: "#C9CCD6", lineText: new Set(["default"]) }
const DARK: Theme = { ink: "#FFFFFF", def: { fill: "#202024", edge: "#9b9ba5", ink: "#FFFFFF" }, canvas: "#0C0C0E", embedFill: "#202024", embedEdge: "#3B3B41", lineText: new Set(["default", "ink"]) }
// ponytail: a module-scoped theme set for the span of one synchronous toSvg call; thread it through every drawer if toSvg ever goes async.
let T: Theme = LIGHT
const sw = (id: string): Swatch => (id === "default" && T.def ? T.def : swatchOf(id))
const AUTO_FONT = 14
const CHAR = 7.5
const CHIP = { h: 22, r: 11, font: 12, pad: 8 }

/** ponytail: wraps by an average glyph width, no real text measurement; the canvas renderer measures, this is the preview. */
const wrap = (text: string, width: number, char: number): string[] => {
  const max = Math.max(4, Math.floor(width / char))
  const lines: string[] = []
  for (const para of text.split("\n")) {
    let cur = ""
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (cur && cur.length + 1 + word.length > max) { lines.push(cur); cur = word } else cur = cur ? `${cur} ${word}` : word
    }
    lines.push(cur)
  }
  return lines
}

const fontOf = (e: BoardElement): number => fixedPxOf(e) ?? AUTO_FONT
const fillColor = (e: BoardElement): string => sw(e.style.color).fill
/** Line / text colour of an element whose colour is the stroke itself (arrows, freehand, text). */
const lineColor = (e: BoardElement): string => (T.lineText.has(e.style.color) ? T.ink : parseColor(e.style.color)?.kind === "custom" ? e.style.color : sw(e.style.color).edge)
const outlineColor = (e: BoardElement): string => { const s = resolveStyle(e).stroke; return s === "auto" ? sw(e.style.color).edge : sw(s).fill }

const dash = (e: BoardElement): string => {
  const st = resolveStyle(e)
  const w = STROKE_WIDTH[e.type][st.strokeWidth]
  if (st.strokeStyle === "dashed") return ` stroke-dasharray="${n(w * 4)} ${n(w * 3)}"`
  if (st.strokeStyle === "dotted") return ` stroke-dasharray="0.1 ${n(w * 2.2)}" stroke-linecap="round"`
  return ""
}
const stroke = (e: BoardElement, color: string): string => {
  const st = resolveStyle(e)
  return st.strokeStyle === "none" ? "" : ` stroke="${color}" stroke-width="${n(STROKE_WIDTH[e.type][st.strokeWidth])}"${dash(e)}`
}
const fillAttr = (e: BoardElement, color: string): string => {
  const f = resolveStyle(e).fill
  return f === "none" ? ` fill="none"` : f === "subtle" ? ` fill="${color}" fill-opacity="0.18"` : ` fill="${color}"`
}

/** The colour of text with an explicit `textColor`: a custom hex as is, a palette id by its edge, `default` as the board ink. */
const textInk = (textColor: string, auto: string): string => (textColor === "auto" ? auto : textColor.startsWith("#") ? textColor : textColor === "default" ? T.ink : sw(textColor).edge)

/** Text inside a box: alignment, size and weight from the style; `top` anchors to the top edge (notes, text, frames). */
const label = (e: BoardElement, box: { x: number; y: number; w: number; h: number }, ink: string, top = false): string => {
  if (!e.text) return ""
  const st = resolveStyle(e)
  const size = fontOf(e), pad = 8
  const lines = wrap(e.text, box.w - 2 * pad, CHAR * (size / AUTO_FONT)).slice(0, 8)
  const x = st.textAlign === "left" ? box.x + pad : st.textAlign === "right" ? box.x + box.w - pad : box.x + box.w / 2
  const anchor = st.textAlign === "left" ? "start" : st.textAlign === "right" ? "end" : "middle"
  const step = size + 4
  const y0 = top ? box.y + pad + size * 0.8 : box.y + box.h / 2 - ((lines.length - 1) * step) / 2 + size / 3
  return `<text x="${n(x)}" y="${n(y0)}" font-size="${size}" font-family="${FONT_STACKS[st.font]}" font-weight="${WEIGHT_CSS[st.weight]}" fill="${textInk(st.textColor, ink)}" text-anchor="${anchor}">` +
    lines.map((l, i) => `<tspan x="${n(x)}" dy="${i === 0 ? 0 : step}">${esc(l)}</tspan>`).join("") + `</text>`
}

const shapeSvg = (e: BoardElement): string => {
  const st = resolveStyle(e)
  const kind = shapeKindOf(e) ?? "rect"
  const r = radiusOf(e)
  const d = pathToSvg(SHAPES[kind].path(e.w, e.h, r), e.x, e.y)
  const inset = SHAPES[kind].inset
  const box = { x: e.x + e.w * inset.l, y: e.y + e.h * inset.t, w: e.w * (1 - inset.l - inset.r), h: e.h * (1 - inset.t - inset.b) }
  return `<path d="${d}"${fillAttr(e, fillColor(e))}${stroke(e, outlineColor(e))}/>` + label(e, box, sw(e.style.color).ink)
}

const arrowSvg = (e: BoardElement, routes: ReturnType<typeof routeBoard>): string => {
  const r = routes.routes.get(e.id)
  if (!r) return ""
  const color = lineColor(e)
  const w = STROKE_WIDTH.arrow[resolveStyle(e).strokeWidth]
  const size = HEAD_SIZE[resolveStyle(e).strokeWidth]
  let out = `<path d="${pathToSvg(routePath(r))}" fill="none" stroke="${color}" stroke-width="${n(w)}" stroke-linejoin="round" stroke-linecap="round"${dash(e).replace(/ stroke-linecap="round"/, "")}/>`
  for (const [which, tip, dir, head] of [["start", r.points[0]!, r.headDir.start, e.startHead ?? "none"], ["end", r.points.at(-1)!, r.headDir.end, e.endHead ?? "open"]] as const) {
    if (!routes.heads[which].has(e.id)) continue
    const h = headShape(head, tip, dir, size)
    if (!h) continue
    const fill = h.fill === "solid" ? color : h.fill === "hollow" ? "#FFFFFF" : "none"
    out += `<path d="${pathToSvg(h.path)}" fill="${fill}" stroke="${color}" stroke-width="${n(w)}" stroke-linejoin="round" stroke-linecap="round"/>`
  }
  if (e.text) {
    const tw = Math.max(24, e.text.length * CHAR * (CHIP.font / AUTO_FONT) + 2 * CHIP.pad)
    const c = r.labelAt
    const chip = resolveStyle(e).fill === "none" ? "" : `<rect x="${n(c.x - tw / 2)}" y="${n(c.y - CHIP.h / 2)}" width="${n(tw)}" height="${CHIP.h}" rx="${CHIP.r}" fill="${T.embedFill}" stroke="${T.embedEdge}"/>`
    out += chip + `<text x="${n(c.x)}" y="${n(c.y + CHIP.font / 3)}" font-size="${CHIP.font}" font-family="sans-serif" fill="${T.ink}" text-anchor="middle">${esc(e.text)}</text>`
  }
  return out
}

const AUTHOR = { px: 12, pad: 14, alpha: 0.6 }
/** A note's author line, bottom-left in the note's ink at reduced opacity, cut to the note's width (same place as the canvas draws it). */
const authorLine = (e: BoardElement): string => {
  if (!e.author) return ""
  const max = Math.max(1, Math.floor((e.w - AUTHOR.pad * 2) / (AUTHOR.px * 0.55)))
  const name = e.author.length > max ? `${e.author.slice(0, Math.max(1, max - 1))}…` : e.author
  return `<text x="${n(e.x + AUTHOR.pad)}" y="${n(e.y + e.h - AUTHOR.pad)}" font-size="${AUTHOR.px}" font-weight="500" font-family="sans-serif" fill="${sw(e.style.color).ink}" fill-opacity="${AUTHOR.alpha}">${esc(name)}</text>`
}

/** An embed is a plain titled card (depth 1: what it points at is never drawn here, so a cycle cannot grow the file). */
const embedSvg = (e: BoardElement): string => {
  const title = e.ref?.target ? `Embedded ${e.ref.target.kind}` : "Embedded item"
  return `<rect x="${n(e.x)}" y="${n(e.y)}" width="${n(e.w)}" height="${n(e.h)}" rx="${CORNER_RADIUS.embed}" fill="${T.embedFill}" stroke="${T.embedEdge}"/>` +
    `<text x="${n(e.x + 12)}" y="${n(e.y + 26)}" font-size="14" font-weight="500" font-family="sans-serif" fill="${T.ink}">${esc(title)}</text>`
}

type Draw = (e: BoardElement, routes: ReturnType<typeof routeBoard>, images?: ReadonlyMap<string, string>) => string
const DRAW: Record<BoardElement["type"], Draw> = {
  note: (e) => {
    const r = radiusOf(e)
    return `<path d="${pathToSvg(SHAPES.rect.path(e.w, e.h, r), e.x, e.y)}"${fillAttr(e, fillColor(e))}${stroke(e, outlineColor(e))}/>` + label(e, e, sw(e.style.color).ink, true) + authorLine(e)
  },
  text: (e) => label(e, e, lineColor(e), true),
  rect: shapeSvg,
  ellipse: shapeSvg,
  diamond: shapeSvg,
  frame: (e) => {
    const r = radiusOf(e)
    const d = pathToSvg(SHAPES.rect.path(e.w, e.h, r), e.x, e.y)
    const tint = T.lineText.has(e.style.color) ? T.ink : fillColor(e)
    const fill = resolveStyle(e).fill === "none" ? ` fill="none"` : ` fill="${tint}" fill-opacity="${resolveStyle(e).fill === "solid" ? 1 : 0.08}"`
    return `<path d="${d}"${fill}${stroke(e, lineColor(e))}/>` + label(e, { x: e.x, y: e.y - 28, w: e.w, h: 28 }, T.ink, true)
  },
  freehand: (e) => {
    const p = e.points ?? []
    const pts = Array.from({ length: Math.floor(p.length / 2) }, (_, i) => `${n(e.x + p[2 * i]!)},${n(e.y + p[2 * i + 1]!)}`).join(" ")
    const st = resolveStyle(e)
    const hl = st.fill === "subtle"
    return `<polyline points="${pts}" fill="none" stroke="${lineColor(e)}" stroke-width="${n(STROKE_WIDTH.freehand[st.strokeWidth] * (hl ? 3 : 1))}"${hl ? ` stroke-opacity="0.35"` : ""} stroke-linecap="round" stroke-linejoin="round"/>`
  },
  image: (e, _routes, images) => {
    const href = e.artifactId && images?.get(e.artifactId)
    if (href) return `<image x="${n(e.x)}" y="${n(e.y)}" width="${n(e.w)}" height="${n(e.h)}" preserveAspectRatio="none" href="${esc(href)}"/>`
    return `<rect x="${n(e.x)}" y="${n(e.y)}" width="${n(e.w)}" height="${n(e.h)}" fill="${sw("gray").fill}" stroke="${T.ink}"/>` + label(e, e, T.ink)
  },
  embed: (e) => embedSvg(e),
  arrow: arrowSvg
}

/** What an element draws outside its box: a frame's title, an arrow's head and label. */
const EDGE = 200

export interface SvgOptions {
  /** The canvas as the editor draws it (dark), for a card; the default is the white page of an export. */
  dark?: boolean
  /** A smallest picture (a lone shape stays its size on a page, not zoomed to fill): the content is centred in it. */
  min?: { w: number; h: number }
  /** The picture's width over its height (a card's paper): the view box grows on the short side, the content stays centred and whole. */
  aspect?: number
  /** Only this part of the board, in board coordinates (`min` and `aspect` don't apply). */
  view?: Rect
  /** The pictures of image elements, by artifact id, as data: addresses; one that is missing stays a grey box. */
  images?: ReadonlyMap<string, string>
}

/** The preview of a board as SVG, deterministic. Same function on the server and the client. */
export const toSvg = (board: Board, padding = 32, opts: SvgOptions = {}): string => {
  T = opts.dark ? DARK : LIGHT
  try {
    const shapes = byId(board)
    const routes = routeBoard(board, shapes)
    const boxes = board.elements.flatMap((e) => { const b = boundsOf(e, shapes); return b ? [b] : [] })
    const box = union(boxes) ?? { x: 0, y: 0, w: 0, h: 0 }
    let x = box.x - padding, y = box.y - padding, w = box.w + 2 * padding, h = box.h + 2 * padding
    if (opts.view) ({ x, y, w, h } = opts.view)
    else if (opts.min) {
      const W = Math.max(w, opts.min.w), H = Math.max(h, opts.min.h)
      x -= (W - w) / 2; y -= (H - h) / 2; w = W; h = H
    }
    if (opts.aspect && !opts.view) {
      const W = Math.max(w, h * opts.aspect), H = W / opts.aspect
      x -= (W - w) / 2; y -= (H - h) / 2; w = W; h = H
    }
    const seen = (e: BoardElement): boolean => { const b = opts.view && boundsOf(e, shapes); return !b || overlaps({ x: b.x - EDGE, y: b.y - EDGE, w: b.w + 2 * EDGE, h: b.h + 2 * EDGE }, { x, y, w, h }) }
    const bg = board.background === "default" && T.canvas ? T.canvas : sw(board.background).fill
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(x)} ${n(y)} ${n(w)} ${n(h)}" width="${n(w)}" height="${n(h)}">` +
      `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${bg}"/>` +
      board.elements.filter((e) => seen(e)).map((e) => DRAW[e.type](e, routes, opts.images)).join("") + `</svg>`
  } finally {
    T = LIGHT
  }
}
