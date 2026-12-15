// One place that knows every optional field of an element: reading (validate, drop unknown values), writing (fixed order,
// defaults omitted). json.ts and yjs.ts both go through here, so the two encodings cannot drift.
import { canonicalColor } from "./palette.ts"
import { ARROW_DEFAULTS, FONT_PX_MAX, FONT_PX_MIN, SHAPE_OF_TYPE, STYLE_DEFAULTS } from "./defaults.ts"
import { MAX_VIA } from "./segments.ts"
import { type EnumField, isEnum } from "./enums.ts"
import type { BoardElement, ElementStyle } from "./types.ts"

/** Fixed order of the stored `style` object after `color`. */
export const STYLE_KEYS = ["stroke", "strokeWidth", "strokeStyle", "fill", "corner", "fontSize", "textAlign", "font", "weight", "textColor", "fontPx"] as const
/** Fixed order of the element extras after `artifactId`. */
export const EXTRA_KEYS = ["shape", "route", "startHead", "endHead", "bend", "via", "labelAt", "locked", "groupId", "author", "noteSize"] as const
export type StyleKey = (typeof STYLE_KEYS)[number]
export type ExtraKey = (typeof EXTRA_KEYS)[number]

const unit = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1
const via = (v: unknown): v is number[] => Array.isArray(v) && v.length >= 2 && v.length <= 2 * MAX_VIA && v.length % 2 === 0 && v.every((n) => typeof n === "number" && Number.isFinite(n))
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0
const enumOf = (f: EnumField) => (v: unknown): boolean => isEnum(f, v)

const STYLE_VALID: Record<StyleKey, (v: unknown) => boolean> = {
  stroke: (v) => v === "auto" || canonicalColor(v) !== null, strokeWidth: enumOf("strokeWidth"), strokeStyle: enumOf("strokeStyle"), fill: enumOf("fill"), corner: enumOf("corner"),
  fontSize: enumOf("fontSize"), textAlign: enumOf("textAlign"), font: enumOf("font"), weight: enumOf("weight"),
  textColor: (v) => v === "auto" || canonicalColor(v) !== null,
  fontPx: (v) => typeof v === "number" && Number.isInteger(v) && v >= FONT_PX_MIN && v <= FONT_PX_MAX
}
/** Style fields holding a colour: "auto" or a palette id / custom hex, stored canonical. */
const COLOR_KEYS: ReadonlySet<string> = new Set(["stroke", "textColor"])
const EXTRA_VALID: Record<ExtraKey, (v: unknown) => boolean> = {
  shape: enumOf("shape"), route: enumOf("route"), startHead: enumOf("startHead"), endHead: enumOf("endHead"), bend: unit, via, labelAt: unit,
  locked: enumOf("locked"), groupId: text, author: text, noteSize: enumOf("noteSize")
}

const styleDefault = (type: BoardElement["type"], k: StyleKey): unknown => STYLE_DEFAULTS[type][k]
const extraDefault = (type: BoardElement["type"], k: ExtraKey): unknown =>
  k === "shape" ? SHAPE_OF_TYPE[type] : k === "route" || k === "startHead" || k === "endHead" || k === "bend" || k === "labelAt" ? ARROW_DEFAULTS[k] : k === "noteSize" ? "card" : undefined

/** The style of a raw element: colour kept as written (unknown ids stay), other fields only when valid and not the default. */
export const readStyle = (raw: unknown, type: BoardElement["type"]): ElementStyle => {
  const r = { ...((raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>) }
  // v1 stored `bold: true`; weight is the one representation now (an explicit weight wins).
  if (r.bold === true && !STYLE_VALID.weight(r.weight)) r.weight = "bold"
  const style: ElementStyle = { color: canonicalColor(r.color) ?? "default" }
  const out = style as unknown as Record<string, unknown>
  for (const k of STYLE_KEYS) {
    const v = COLOR_KEYS.has(k) && r[k] !== "auto" ? canonicalColor(r[k]) : r[k]
    if (STYLE_VALID[k](r[k]) && v !== styleDefault(type, k)) out[k] = v
  }
  return style
}

/** The extras of a raw element, same rules. */
export const readExtras = (r: Record<string, unknown>, type: BoardElement["type"]): Partial<BoardElement> => {
  const out: Record<string, unknown> = {}
  for (const k of EXTRA_KEYS) if (EXTRA_VALID[k](r[k]) && r[k] !== extraDefault(type, k)) out[k] = r[k]
  return out as Partial<BoardElement>
}

/** The style as it is stored: `color` always, then the non-default fields in `STYLE_KEYS` order. */
export const styleOut = (e: Pick<BoardElement, "type" | "style">): Record<string, unknown> => {
  const s = e.style as unknown as Record<string, unknown>
  const o: Record<string, unknown> = { color: canonicalColor(e.style.color) ?? e.style.color }
  for (const k of STYLE_KEYS) {
    const v = COLOR_KEYS.has(k) && s[k] !== "auto" ? (canonicalColor(s[k]) ?? s[k]) : s[k]
    if (v !== undefined && v !== styleDefault(e.type, k)) o[k] = v
  }
  return o
}

/** The extras as stored: present, valid and not the default, in `EXTRA_KEYS` order. */
export const extrasOut = (e: BoardElement): Record<string, unknown> => {
  const o: Record<string, unknown> = {}
  const src = e as unknown as Record<string, unknown>
  for (const k of EXTRA_KEYS) if (src[k] !== undefined && src[k] !== extraDefault(e.type, k)) o[k] = src[k]
  return o
}
