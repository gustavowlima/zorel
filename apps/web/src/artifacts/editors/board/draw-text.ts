// Text inside elements: wrapping, shrink-to-fit, alignment, size tokens and bold. Wrapped lines and fitted sizes are cached
// per (font, box, text) because measuring is the slow part of drawing text; both keys carry weight and size.
import { type BoardElement, FONT_STACKS, fixedPx, fixedPxOf, resolveStyle, shapeKindOf, SHAPES, WEIGHT_CSS } from "@zorel/board-core"
import { type Ctx, type Env, readable } from "./draw-base"
import { m } from "./messages"
import type { Palette } from "./palette"

/** Text per element type: the size an `auto` text starts at (and shrinks from until it fits), the padding and whether it hangs from the top of the box. */
interface TextSpec { max: number; min: number; pad: number; top: boolean }
const TEXT_SPEC: Readonly<Record<BoardElement["type"], TextSpec>> = {
  note: { max: 16, min: 11, pad: 14, top: true },
  text: { max: 16, min: 16, pad: 6, top: true },
  rect: { max: 15, min: 11, pad: 10, top: false },
  ellipse: { max: 15, min: 11, pad: 6, top: false },
  diamond: { max: 15, min: 11, pad: 4, top: false },
  frame: { max: 13, min: 13, pad: 0, top: true },
  arrow: { max: 12, min: 12, pad: 0, top: false },
  freehand: { max: 14, min: 14, pad: 0, top: false },
  image: { max: 13, min: 13, pad: 10, top: false },
  embed: { max: 13, min: 13, pad: 10, top: false }
}
const LINE = 1.3

type Styled = Pick<BoardElement, "type" | "style">
/** The size a text field over this element starts at, in world px (the editor overlay uses it): the exact size or token, or the auto start size. */
export const fontPxOf = (el: Styled): number => fixedPxOf(el) ?? TEXT_SPEC[el.type].max
/** The weight a text over this element is drawn in (the style's weight; its default is per type). */
export const weightFor = (el: Styled): number => WEIGHT_CSS[resolveStyle(el).weight]
/** The CSS font family of a text over this element; sans is the app's own font. */
export const familyOf = (el: Styled, p: Pick<Palette, "font">): string => {
  const f = resolveStyle(el).font
  return f === "sans" ? p.font : FONT_STACKS[f]
}
/** The colour a text is drawn in: the style's `textColor`, else `auto` (what the caller derived from the fill). */
export const textInkOf = (el: Styled, p: Pick<Palette, "stroke">, auto: string): string => {
  const c = resolveStyle(el).textColor
  return c === "auto" ? auto : p.stroke(c)
}

/** Entries a layout cache holds before it starts over: more than the texts of a 5k board, or every frame would measure again. */
export const CACHE_MAX = 20_000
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
  if (wrapCache.size > CACHE_MAX) wrapCache.clear()
  wrapCache.set(key, lines)
  return lines
}

interface Fit { px: number; lines: string[] }
const fitCache = new Map<string, Fit>()
/** The size that makes `text` fit `w` x `h` (`auto` shrinks from `max` to `min`; a fixed size is used as is). */
const fitText = (ctx: Ctx, text: string, w: number, h: number, sizes: { max: number; min: number }, weight: number, family: string): Fit => {
  const key = `${family}|${weight}|${sizes.max}|${sizes.min}|${Math.round(w)}|${Math.round(h)}|${text}`
  const hit = fitCache.get(key)
  if (hit) return hit
  let out: Fit = { px: sizes.min, lines: [] }
  for (let px = sizes.max; px >= sizes.min; px--) {
    const font = `${weight} ${px}px ${family}`
    ctx.font = font
    out = { px, lines: wrap(ctx, text, w, font) }
    if (out.lines.length * px * LINE <= h) break
  }
  if (fitCache.size > CACHE_MAX) fitCache.clear()
  fitCache.set(key, out)
  return out
}

/** A character's average width as a share of the font size: close enough for text too small to read, with no measuring. */
export const ADVANCE = 0.5
export const TEXT_LINE_ALPHA = 0.5
/** A thin line where a line of text `chars` long would be (its middle at `y`), never wider than `max`. */
export const textLine = (ctx: Ctx, align: CanvasTextAlign, x: number, y: number, chars: number, px: number, max = Infinity): void => {
  const w = Math.min(max, chars * px * ADVANCE)
  ctx.fillRect(align === "left" ? x : align === "right" ? x - w : x - w / 2, y - px * 0.15, w, px * 0.3)
}
/** The length of each line a text would wrap to with `per` characters to a line. */
const lineLengths = (text: string, per: number): number[] => {
  const out: number[] = []
  const max = Math.max(1, Math.floor(per))
  for (const para of text.split("\n")) {
    let n = para.length
    do { out.push(Math.min(n, max)); n -= max } while (n > 0)
  }
  return out
}

/** The text box of an element: the shape's inset (a table) minus the type's padding. */
export const textBox = (el: BoardElement): { x: number; y: number; w: number; h: number } => {
  const { pad } = TEXT_SPEC[el.type]
  const i = SHAPES[shapeKindOf(el) ?? "rect"].inset
  // A note with an author line keeps a strip at the bottom for it, so the text never runs under the name.
  const strip = el.type === "note" && el.author ? AUTHOR_STRIP : 0
  return { x: el.x + el.w * i.l + pad, y: el.y + el.h * i.t + pad, w: el.w * (1 - i.l - i.r) - pad * 2, h: el.h * (1 - i.t - i.b) - pad * 2 - strip }
}

/** Height reserved at the bottom of a note for its author line, and the size / opacity that line and the empty-note hint are drawn at. */
export const AUTHOR_STRIP = 28
const AUTHOR_PX = 12
const AUTHOR_ALPHA = 0.6
const HINT_ALPHA = 0.45

/** A note's author, small at the bottom-left in the note's ink at reduced opacity; trimmed with an ellipsis to the note's width. */
export const drawAuthor = (e: Env, el: BoardElement, ink: string): void => {
  if (el.type !== "note" || !el.author || !readable(e, AUTHOR_PX)) return
  const { ctx, p } = e
  const pad = TEXT_SPEC.note.pad
  let name = el.author
  ctx.font = `500 ${AUTHOR_PX}px ${p.font}`
  const room = el.w - pad * 2
  while (name.length > 1 && ctx.measureText(name).width > room) name = `${name.slice(0, -2)}…`
  ctx.globalAlpha = AUTHOR_ALPHA
  ctx.fillStyle = ink
  ctx.textBaseline = "top"
  ctx.textAlign = "left"
  ctx.fillText(name, el.x + pad, el.y + el.h - pad - AUTHOR_PX)
  ctx.globalAlpha = 1
}

/** Draws the element's text in `ink`: aligned by `textAlign`, centred vertically (hanging from the top for free text), shrunk to fit unless a size token is set. */
export const drawText = (e: Env, el: BoardElement, ink: string, box = textBox(el)): void => {
  const { ctx, p } = e
  const st = resolveStyle(el)
  const spec = TEXT_SPEC[el.type]
  if (!el.text) {
    // An empty note hints where the text goes (not part of the content: the exports skip it).
    if (el.type !== "note" || !readable(e, fontPxOf(el))) return
    ctx.font = `${WEIGHT_CSS[st.weight]} ${fontPxOf(el)}px ${familyOf(el, p)}`
    ctx.globalAlpha = HINT_ALPHA
    ctx.fillStyle = textInkOf(el, p, ink)
    ctx.textBaseline = "top"
    ctx.textAlign = "left"
    ctx.fillText(m("notePlaceholder"), box.x, box.y)
    ctx.globalAlpha = 1
    return
  }
  const cx = box.x + box.w / 2
  const x = st.textAlign === "left" ? box.x : st.textAlign === "right" ? box.x + box.w : cx
  const free = el.type === "text"
  const fixed = fixedPx(st)
  if (!readable(e, fixed ?? spec.max)) {
    // Level of detail: a line per wrapped line, shaped like the paragraph.
    let px = fixed ?? spec.max
    let lines = lineLengths(el.text, box.w / (px * ADVANCE))
    while (fixed === null && !free && px > spec.min && lines.length * px * LINE > box.h) lines = lineLengths(el.text, box.w / (--px * ADVANCE))
    const step = px * LINE
    if (!free) lines.length = Math.min(lines.length, Math.max(1, Math.floor((box.h + step * 0.4) / step)))
    const top = spec.top ? box.y : box.y + box.h / 2 - (lines.length * step) / 2
    ctx.fillStyle = textInkOf(el, p, ink)
    ctx.globalAlpha = TEXT_LINE_ALPHA
    for (const [i, chars] of lines.entries()) textLine(ctx, st.textAlign, x, top + i * step + step / 2, chars, px, box.w)
    ctx.globalAlpha = 1
    return
  }
  const weight = WEIGHT_CSS[st.weight]
  const family = familyOf(el, p)
  const sizes = fixed === null ? spec : { max: fixed, min: fixed }
  const fit = fitText(ctx, el.text, box.w, free ? Infinity : box.h, sizes, weight, family)
  const step = fit.px * LINE
  // A fixed size may not fit: keep what fits and end the last line with an ellipsis, never hide the text altogether.
  const room = free ? fit.lines.length : Math.max(1, Math.floor((box.h + step * 0.4) / step))
  const lines = fit.lines.length > room ? [...fit.lines.slice(0, room - 1), `${fit.lines[room - 1]!.replace(/.$/, "")}…`] : fit.lines
  const top = spec.top ? box.y : box.y + box.h / 2 - (lines.length * step) / 2
  ctx.font = `${weight} ${fit.px}px ${family}`
  ctx.fillStyle = textInkOf(el, p, ink)
  ctx.textBaseline = "top"
  ctx.textAlign = st.textAlign
  for (const [i, l] of lines.entries()) ctx.fillText(l, x, top + i * step + (step - fit.px) / 2)
}
