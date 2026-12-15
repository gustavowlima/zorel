import { type AliasMap, aliasesOf } from "./aliases.ts"
import { NEW_ARROW, NEW_STYLE } from "./defaults.ts"
import { extrasOut, styleOut } from "./fields.ts"
import { boundsOf, byId, center, overlaps } from "./geometry.ts"
import type { Board, BoardElement, Rect } from "./types.ts"

export interface OutlineQuery {
  title?: string
  version?: number
  /** Only this frame's alias. */
  frame?: string
  /** Case-insensitive text match. */
  text?: string
  region?: Rect
  /** Embed element id -> `Title (kind) [state]`, resolved by the caller (the outline itself never reads other artifacts). */
  embeds?: ReadonlyMap<string, string>
  kind?: BoardElement["type"]
  /** Hard cap of listed elements (default 200). */
  limit?: number
}

const quote = (s: string): string => `"${s.replace(/\s+/g, " ").trim().slice(0, 80).replace(/"/g, "'")}"`
const rounded = (n: number): number => Math.round(n / 10) * 10

/** Where a free element sits relative to the nearest frame, in words. */
const roughPlace = (el: BoardElement, frames: BoardElement[], alias: Map<string, string>): string => {
  const c = center(el)
  let best: BoardElement | null = null
  let bestD = Infinity
  for (const f of frames) {
    const d = Math.hypot(center(f).x - c.x, center(f).y - c.y)
    if (d < bestD) { best = f; bestD = d }
  }
  if (!best) return `at ${rounded(el.x)},${rounded(el.y)}`
  const dx = c.x - center(best).x, dy = c.y - center(best).y
  const dir = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? "right of" : "left of") : dy >= 0 ? "below" : "above"
  return `${dir} ${alias.get(best.id)}`
}

/** Only what differs from the defaults, compact: `(yellow,dashed){bold,l,serif,24px}`; nothing for a plain element. */
const TEXT_KEYS = ["weight", "fontSize", "textAlign", "font", "textColor", "fontPx"] as const
const styleWords = (el: BoardElement): { paren: string[]; brace: string[] } => {
  const s = styleOut(el)
  const paren = [...(el.style.color === "default" ? [] : [el.style.color])]
  const brace: string[] = []
  for (const [k, v] of Object.entries(s)) {
    if (k === "color" || (NEW_STYLE[el.type] as Record<string, unknown> | undefined)?.[k] === v) continue
    if ((TEXT_KEYS as readonly string[]).includes(k)) brace.push(k === "fontPx" ? `${v}px` : k === "textColor" ? `text:${v}` : String(v))
    else paren.push(k === "stroke" ? `stroke:${v}` : String(v))
  }
  return { paren, brace }
}

const line = (el: BoardElement, map: AliasMap, embeds?: ReadonlyMap<string, string>): string => {
  const a = map.toAlias.get(el.id)!
  const { paren, brace } = styleWords(el)
  const group = el.groupId ? ` group ${map.groups.get(el.groupId)}` : ""
  if (el.type === "embed") return `${a} embed -> ${embeds?.get(el.id) ?? "(not resolved)"}${el.locked ? " locked" : ""}${group}`
  const kind = el.shape && el.shape !== "rect" ? `shape:${el.shape}` : el.type
  return `${a} ${kind}${paren.length ? `(${paren.join(",")})` : ""}${brace.length ? `{${brace.join(",")}}` : ""}${el.locked ? " locked" : ""}${group}${el.text ? ` ${quote(el.text)}` : ""}${el.author ? ` by ${quote(el.author)}` : ""}`
}

const arrowLine = (el: BoardElement, from: string, to: string, map: AliasMap): string => {
  const x = extrasOut(el)
  const { paren } = styleWords(el)
  const extra = [...(x.startHead ? [`start:${x.startHead}`] : []), ...(x.endHead && x.endHead !== NEW_ARROW.endHead ? [`end:${x.endHead}`] : []), ...paren]
  return `${map.toAlias.get(el.id)}: ${from} -> ${to}${x.route ? ` ${x.route}` : ""}${el.text ? ` ${quote(el.text)}` : ""}${extra.length ? ` (${extra.join(", ")})` : ""}`
}

/** The compact text an agent reads instead of the raw JSON: by frame, short aliases, arrows as `n1 -> n5 "label"`. */
export const outline = (board: Board, q: OutlineQuery = {}): string => {
  const map = aliasesOf(board)
  const alias = map.toAlias
  const shapes = byId(board)
  const frames = board.elements.filter((e) => e.type === "frame")
  const frameOnly = q.frame ? map.toId.get(q.frame) : undefined
  const needle = q.text?.toLowerCase()

  const keep = (el: BoardElement): boolean => {
    if (el.type === "arrow" || el.type === "frame") return false
    if (q.kind && el.type !== q.kind) return false
    if (needle && !el.text.toLowerCase().includes(needle)) return false
    if (frameOnly && el.frameId !== frameOnly) return false
    if (q.region) { const b = boundsOf(el, shapes); if (!b || !overlaps(b, q.region)) return false }
    return true
  }
  const items = board.elements.filter(keep)
  const limit = q.limit ?? 200
  const shown = new Set(items.slice(0, limit).map((e) => e.id))

  const head = `board ${quote(q.title ?? "")}${q.version != null ? ` v${q.version}` : ""} · ${board.elements.length} elements · frames ${frames.length}`
  const out = [head]
  for (const f of frames) {
    if (frameOnly && f.id !== frameOnly) continue
    const kids = items.filter((e) => e.frameId === f.id && shown.has(e.id))
    const total = items.filter((e) => e.frameId === f.id).length
    out.push(`[${alias.get(f.id)} ${quote(f.text)} ${total} items]  ${kids.map((e) => line(e, map, q.embeds)).join("  ")}`.trimEnd())
  }
  const known = new Set(frames.map((f) => f.id))
  const free = items.filter((e) => (!e.frameId || !known.has(e.frameId)) && shown.has(e.id))
  if (!frameOnly && free.length) out.push(`free: ${free.map((e) => `${line(e, map, q.embeds)} (${roughPlace(e, frames, alias)})`).join("  ")}`)

  const filtered = !!(q.frame || q.text || q.region || q.kind)
  const touches = (e: BoardElement): boolean =>
    !filtered || [e.from, e.to].some((end) => end && "shape" in end && shown.has(end.shape))
  const arrows = board.elements.filter((e) => e.type === "arrow" && touches(e)).flatMap((e) => {
    const f = e.from && "shape" in e.from ? alias.get(e.from.shape) : undefined
    const t = e.to && "shape" in e.to ? alias.get(e.to.shape) : undefined
    return f && t ? [arrowLine(e, f, t, map)] : []
  })
  if (arrows.length) out.push(`arrows: ${arrows.join(", ")}`)
  if (items.length > shown.size) out.push(`${items.length - shown.size} more, ask for a frame, text, region or kind`)
  return out.join("\n")
}
