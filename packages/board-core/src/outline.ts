import { type AliasMap, aliasesOf } from "./aliases"
import { NEW_ARROW, NEW_STYLE } from "./defaults"
import { extrasOut, styleOut } from "./fields"
import { boundsOf, byId, center, overlaps } from "./geometry"
import type { Board, BoardElement, Rect } from "./types"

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
  /** Characters of each text shown (default 400); a longer one ends in "… +120 chars" and is read whole by its alias. */
  textMax?: number
  /** Each element's exact place and size, `@x,y wxh`, in place of the rough words. */
  positions?: boolean
}

const TEXT_MAX = 400
const quote = (s: string, max = TEXT_MAX): string => {
  const text = s.replace(/\s+/g, " ").trim().replace(/"/g, '\\"')
  return text.length > max ? `"${text.slice(0, max)}…" +${text.length - max} chars` : `"${text}"`
}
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

const boxOf = (el: BoardElement, q: OutlineQuery): string => (q.positions ? ` @${Math.round(el.x)},${Math.round(el.y)} ${Math.round(el.w)}x${Math.round(el.h)}` : "")

const line = (el: BoardElement, map: AliasMap, q: OutlineQuery): string => {
  const a = map.toAlias.get(el.id)!
  const { paren, brace } = styleWords(el)
  const group = el.groupId ? ` group ${map.groups.get(el.groupId)}` : ""
  if (el.type === "embed") return `${a} embed${boxOf(el, q)} -> ${q.embeds?.get(el.id) ?? "(not resolved)"}${el.locked ? " locked" : ""}${group}`
  const kind = el.shape && el.shape !== "rect" ? `shape:${el.shape}` : el.type
  return `${a} ${kind}${boxOf(el, q)}${paren.length ? `(${paren.join(",")})` : ""}${brace.length ? `{${brace.join(",")}}` : ""}${el.locked ? " locked" : ""}${group}${el.text ? ` ${quote(el.text, q.textMax)}` : ""}${el.author ? ` by ${quote(el.author)}` : ""}`
}

/** An arrow's end: the alias it is tied to, else the point where it stops. */
const endOf = (end: BoardElement["from"], alias: Map<string, string>): string =>
  end && "shape" in end ? `${alias.get(end.shape) ?? "nothing"}${end.side === "auto" ? "" : `.${end.side}`}` : end ? `(${rounded(end.x)},${rounded(end.y)})` : "nothing"

const arrowLine = (el: BoardElement, map: AliasMap, q: OutlineQuery): string => {
  const x = extrasOut(el)
  const { paren } = styleWords(el)
  const corners = x.via as number[] | undefined
  const extra = [...(corners ? [q.positions ? `via ${corners.map((v, i) => (i % 2 ? `${v}` : `${i ? " " : ""}${v},`)).join("")}` : `${corners.length / 2} corners`] : []), ...(x.bend !== undefined ? [`bend:${x.bend}`] : []), ...(x.startHead ? [`start:${x.startHead}`] : []), ...(x.endHead && x.endHead !== NEW_ARROW.endHead ? [`end:${x.endHead}`] : []), ...paren]
  return `${map.toAlias.get(el.id)}: ${endOf(el.from, map.toAlias)} -> ${endOf(el.to, map.toAlias)}${x.route ? ` ${x.route}` : ""}${el.text ? ` ${quote(el.text, q.textMax)}` : ""}${extra.length ? ` (${extra.join(", ")})` : ""}`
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
    if (!total && !frameOnly && (q.kind || q.text)) continue // nothing found in it
    out.push(`[${alias.get(f.id)}${boxOf(f, q)} ${quote(f.text)} ${total} items]  ${kids.map((e) => line(e, map, q)).join("  ")}`.trimEnd())
  }
  const known = new Set(frames.map((f) => f.id))
  const free = items.filter((e) => (!e.frameId || !known.has(e.frameId)) && shown.has(e.id))
  if (!frameOnly && free.length) out.push(`free: ${free.map((e) => q.positions ? line(e, map, q) : `${line(e, map, q)} (${roughPlace(e, frames, alias)})`).join("  ")}`)

  const filtered = !!(q.frame || q.text || q.region || q.kind)
  const touches = (e: BoardElement): boolean =>
    !filtered || [e.from, e.to].some((end) => end && "shape" in end && shown.has(end.shape))
  const arrows = board.elements.filter((e) => e.type === "arrow" && touches(e)).map((e) => arrowLine(e, map, q))
  if (arrows.length) out.push(`arrows: ${arrows.join(", ")}`)
  if (items.length > shown.size) out.push(`${items.length - shown.size} more, ask for a frame, text, region or kind`)
  return out.join("\n")
}

/** One element by its alias, its text whole and with its line breaks. */
export const elementText = (board: Board, alias: string, q: OutlineQuery = {}): string | undefined => {
  const map = aliasesOf(board)
  const el = board.elements.find((e) => e.id === map.toId.get(alias))
  if (!el) return undefined
  return `${el.type === "arrow" ? arrowLine({ ...el, text: "" }, map, q) : line({ ...el, text: "" }, map, q)}${el.text ? `\n${el.text}` : ""}`
}

/** A board too big to list whole: its frames with how many items each has, and how the frames are linked. */
export const overview = (board: Board): string => {
  const { toAlias: alias } = aliasesOf(board)
  const shapes = byId(board)
  const frames = board.elements.filter((e) => e.type === "frame")
  const known = new Set(frames.map((f) => f.id))
  const placeOf = (el: BoardElement | undefined): string => (el && known.has(el.id) ? alias.get(el.id)! : el?.frameId && known.has(el.frameId) ? alias.get(el.frameId)! : "free")
  const count = new Map<string, number>()
  const links = new Map<string, number>()
  const add = (to: Map<string, number>, key: string) => to.set(key, (to.get(key) ?? 0) + 1)
  for (const e of board.elements) {
    if (e.type === "frame") continue
    if (e.type !== "arrow") { add(count, placeOf(e)); continue }
    const [from, to] = [e.from, e.to].map((end) => placeOf(end && "shape" in end ? shapes.get(end.shape) : undefined))
    if (from !== to) add(links, `${from} -> ${to}`)
  }
  return [
    `board map · ${board.elements.length} elements · too many to list at once`,
    ...frames.map((f) => `[${alias.get(f.id)} ${quote(f.text, 80)} ${count.get(alias.get(f.id)!) ?? 0} items]`),
    ...(count.has("free") ? [`free: ${count.get("free")} items outside frames`] : []),
    ...(links.size ? [`arrows between frames: ${[...links].map(([way, n]) => `${way} (${n})`).join(", ")}`] : []),
    "Read one part at a time: frame (f1), text or kind."
  ].join("\n")
}
