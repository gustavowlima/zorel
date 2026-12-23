// Cell styles. A cell's `s` is a style id: the canonical text of a validated record (`b;al=center;f=currency;d=1`), keys in
// a fixed order, so equal styles always have the same id (the dedupe), ids are stable across clients and versions, and the
// Yjs codec, the saved file and the diff carry them as the plain strings they already carried. Colours are ids of the palette
// below (the UI maps each to a design token) or a custom "#rrggbb"; nothing else is accepted. The old `f:<format>` ids still read.
import { canonicalPaletteOrHex } from "@zorel/contracts/hex-color"
import { FORMATS, type Format } from "./format-names"

export const PALETTE = ["gray", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"] as const
export type ColorId = (typeof PALETTE)[number]
/** A text or fill colour: a palette id, or a custom lowercase "#rrggbb" (kept as written by files that predate it: ids only). */
export type SheetColor = ColorId | `#${string}`
export const ALIGNS = ["left", "center", "right"] as const
export type Align = (typeof ALIGNS)[number]
export const VALIGNS = ["top", "bottom"] as const
export type VAlign = (typeof VALIGNS)[number]
/** Edges that carry a border: t(op), r(ight), b(ottom), l(eft), always in this order. */
export const EDGES = ["t", "r", "b", "l"] as const
export const MAX_DECIMALS = 10

export interface Style {
  b?: true
  i?: true
  u?: true
  /** strike-through */
  x?: true
  al?: Align
  /** wrap text */
  wr?: true
  tc?: SheetColor
  fc?: SheetColor
  /** border edges, e.g. "tb" */
  bd?: string
  f?: Exclude<Format, "general">
  d?: number
  /** vertical alignment; absent = the middle */
  va?: VAlign
  /** what the cell is, beyond a value: "check" (a checkbox over a boolean) or "list:<id>" (a dropdown; its options are the tab's `lists[id]`) */
  k?: string
}
/** A change to a style: a field set, or `null` to clear it. */
export type StylePatch = { [K in keyof Style]?: Style[K] | null }

type Field = { [K in keyof Style]-?: { key: K; read: (raw: string | undefined) => Style[K] | undefined} }[keyof Style]
const FLAG = (key: "b" | "i" | "u" | "x" | "wr"): Field => ({ key, read: (raw) => (raw === "" ? true : undefined) }) as Field
const oneOf = <T extends string>(list: readonly T[]) => (raw: string | undefined) => (list as readonly string[]).includes(raw ?? "") ? (raw as T) : undefined
const color = (raw: string | undefined) => (canonicalPaletteOrHex(raw, PALETTE) ?? undefined) as SheetColor | undefined
const edges = (raw: string | undefined) => {
  const kept = EDGES.filter((e) => raw?.includes(e)).join("")
  return kept || undefined
}

// One row per field, in id order: how to read (validate) it. A new style field is one row.
const FIELDS: readonly Field[] = [
  FLAG("b"), FLAG("i"), FLAG("u"), FLAG("x"), FLAG("wr"),
  { key: "al", read: oneOf(ALIGNS) },
  { key: "tc", read: color },
  { key: "fc", read: color },
  { key: "bd", read: edges },
  { key: "f", read: (raw) => { const f = oneOf(FORMATS)(raw); return f === "general" ? undefined : f } },
  { key: "d", read: (raw) => { const n = Number(raw); return raw && Number.isInteger(n) && n >= 0 && n <= MAX_DECIMALS ? n : undefined } },
  { key: "va", read: oneOf(VALIGNS) },
  { key: "k", read: (raw) => (raw && /^(check|list:[\w-]{1,40})$/.test(raw) ? raw : undefined) }
] as Field[]

const cache = new Map<string, Style>()

/** The record behind an id; anything invalid in it is dropped. An undefined or empty id is the empty style. */
export function parseStyle(id: string | undefined): Style {
  if (!id) return {}
  const hit = cache.get(id)
  if (hit) return hit
  const legacy = id.startsWith("f:") ? `f=${id.slice(2)}` : id
  const raw = new Map(legacy.split(";").map((part) => { const at = part.indexOf("="); return at < 0 ? [part, ""] as const : [part.slice(0, at), part.slice(at + 1)] as const }))
  const out: Record<string, unknown> = {}
  for (const field of FIELDS) {
    const v = field.read(raw.get(field.key))
    if (v !== undefined) out[field.key] = v
  }
  if (cache.size > 2000) cache.clear()
  cache.set(id, out as Style)
  return out as Style
}

/** The canonical id of a record, or undefined for the empty style (a cell then carries no `s`). */
export function styleId(style: Style): string | undefined {
  const parts: string[] = []
  for (const field of FIELDS) {
    const given = style[field.key]
    const ok = given === undefined ? undefined : field.read(given === true ? "" : String(given))
    if (ok !== undefined) parts.push(ok === true ? field.key : `${field.key}=${ok}`)
  }
  return parts.length ? parts.join(";") : undefined
}

/** The id after applying `patch` to the style behind `id` (undefined when nothing is left). */
export function patchStyle(id: string | undefined, patch: StylePatch): string | undefined {
  const next: Record<string, unknown> = { ...parseStyle(id) }
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined) delete next[k]
    else next[k] = v
  }
  return styleId(next as Style)
}

/** Which edges of a range's cell get a border for each kind of border command. `none` clears every edge. */
export type BorderKind = "all" | "outer" | "inner" | "bottom" | "top" | "left" | "right" | "none"
export const BORDER_KINDS: readonly BorderKind[] = ["all", "outer", "inner", "bottom", "top", "left", "right", "none"]
const BORDER_EDGES: Record<BorderKind, (at: { first: { r: boolean; c: boolean }; last: { r: boolean; c: boolean } }) => string> = {
  all: () => "trbl",
  outer: ({ first, last }) => `${first.r ? "t" : ""}${last.c ? "r" : ""}${last.r ? "b" : ""}${first.c ? "l" : ""}`,
  inner: ({ first, last }) => `${first.r ? "" : "t"}${last.c ? "" : "r"}${last.r ? "" : "b"}${first.c ? "" : "l"}`,
  bottom: ({ last }) => (last.r ? "b" : ""),
  top: ({ first }) => (first.r ? "t" : ""),
  left: ({ first }) => (first.c ? "l" : ""),
  right: ({ last }) => (last.c ? "r" : ""),
  none: () => ""
}

/** The id of a cell at the edge position `at` of a range after a border command: it adds edges (`none` removes all). */
export function withBorders(id: string | undefined, kind: BorderKind, at: { first: { r: boolean; c: boolean }; last: { r: boolean; c: boolean } }): string | undefined {
  if (kind === "none") return patchStyle(id, { bd: null })
  const added = BORDER_EDGES[kind](at)
  return added ? patchStyle(id, { bd: (parseStyle(id).bd ?? "") + added }) : id
}
