import { boundsOf, byId, route, union } from "./geometry.ts"
import { type Board, type BoardElement, COLORS } from "./types.ts"

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const n = (v: number): string => String(Math.round(v * 100) / 100)
const fill = (e: BoardElement): string => COLORS[e.style.color] ?? COLORS.default!
const INK = "#1F2937"
const FONT = 14
const CHAR = 7.5

/** ponytail: wraps by an average glyph width, no real text measurement; the canvas renderer measures, this is the preview. */
const wrap = (text: string, width: number): string[] => {
  const max = Math.max(4, Math.floor(width / CHAR))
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

const label = (e: BoardElement, x: number, y: number, w: number, anchor: "start" | "middle", top = false): string => {
  if (!e.text) return ""
  const lines = wrap(e.text, w - 16).slice(0, 8)
  const y0 = top ? y + FONT : y - ((lines.length - 1) * (FONT + 4)) / 2 + FONT / 3
  return `<text x="${n(x)}" y="${n(y0)}" font-size="${FONT}" font-family="sans-serif" fill="${INK}" text-anchor="${anchor}">` +
    lines.map((l, i) => `<tspan x="${n(x)}" dy="${i === 0 ? 0 : FONT + 4}">${esc(l)}</tspan>`).join("") + `</text>`
}

const draw: Record<BoardElement["type"], (e: BoardElement, shapes: Map<string, BoardElement>) => string> = {
  note: (e) => `<rect x="${n(e.x)}" y="${n(e.y)}" width="${n(e.w)}" height="${n(e.h)}" rx="4" fill="${fill(e)}"/>` + label(e, e.x + 8, e.y, e.w, "start", true),
  text: (e) => label(e, e.x, e.y, e.w, "start", true),
  rect: (e) => `<rect x="${n(e.x)}" y="${n(e.y)}" width="${n(e.w)}" height="${n(e.h)}" rx="6" fill="${fill(e)}" stroke="${INK}"/>` + label(e, e.x + e.w / 2, e.y + e.h / 2, e.w, "middle"),
  ellipse: (e) => `<ellipse cx="${n(e.x + e.w / 2)}" cy="${n(e.y + e.h / 2)}" rx="${n(e.w / 2)}" ry="${n(e.h / 2)}" fill="${fill(e)}" stroke="${INK}"/>` + label(e, e.x + e.w / 2, e.y + e.h / 2, e.w, "middle"),
  diamond: (e) => `<polygon points="${n(e.x + e.w / 2)},${n(e.y)} ${n(e.x + e.w)},${n(e.y + e.h / 2)} ${n(e.x + e.w / 2)},${n(e.y + e.h)} ${n(e.x)},${n(e.y + e.h / 2)}" fill="${fill(e)}" stroke="${INK}"/>` + label(e, e.x + e.w / 2, e.y + e.h / 2, e.w, "middle"),
  frame: (e) => `<rect x="${n(e.x)}" y="${n(e.y)}" width="${n(e.w)}" height="${n(e.h)}" rx="8" fill="none" stroke="${INK}" stroke-dasharray="6 4"/>` + label(e, e.x + 8, e.y - 20, e.w, "start", true),
  freehand: (e) => {
    const p = e.points ?? []
    const pts = Array.from({ length: Math.floor(p.length / 2) }, (_, i) => `${n(e.x + p[2 * i]!)},${n(e.y + p[2 * i + 1]!)}`).join(" ")
    return `<polyline points="${pts}" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
  },
  image: (e) => `<rect x="${n(e.x)}" y="${n(e.y)}" width="${n(e.w)}" height="${n(e.h)}" fill="${COLORS.gray}" stroke="${INK}"/>` + label(e, e.x + e.w / 2, e.y + e.h / 2, e.w, "middle"),
  arrow: (e, shapes) => {
    const pts = route(e, shapes)
    if (!pts) return ""
    const [a, b] = pts as [{ x: number; y: number }, { x: number; y: number }]
    const ang = Math.atan2(b.y - a.y, b.x - a.x), s = 10
    const head = [Math.PI * 0.85, -Math.PI * 0.85].map((d) => `${n(b.x + s * Math.cos(ang + d))},${n(b.y + s * Math.sin(ang + d))}`)
    const mid = e.text ? label(e, (a.x + b.x) / 2, (a.y + b.y) / 2 - 6, 200, "middle") : ""
    return `<line x1="${n(a.x)}" y1="${n(a.y)}" x2="${n(b.x)}" y2="${n(b.y)}" stroke="${INK}" stroke-width="2"/><polyline points="${head[0]} ${n(b.x)},${n(b.y)} ${head[1]}" fill="none" stroke="${INK}" stroke-width="2"/>` + mid
  }
}

/** The preview of a board as SVG, deterministic. Same function on the server and the client. */
export const toSvg = (board: Board, padding = 32): string => {
  const shapes = byId(board)
  const boxes = board.elements.flatMap((e) => { const b = boundsOf(e, shapes); return b ? [b] : [] })
  const box = union(boxes) ?? { x: 0, y: 0, w: 0, h: 0 }
  const x = box.x - padding, y = box.y - padding, w = box.w + 2 * padding, h = box.h + 2 * padding
  const bg = COLORS[board.background] ?? COLORS.default!
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(x)} ${n(y)} ${n(w)} ${n(h)}" width="${n(w)}" height="${n(h)}">` +
    `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${bg}"/>` +
    board.elements.map((e) => draw[e.type](e, shapes)).join("") + `</svg>`
}
