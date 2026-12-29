import { aliasesOf } from "./aliases"
import { readRef, refOut } from "./ref"
import { extrasOut, readExtras, readStyle, styleOut } from "./fields"
import type { ArrowEnd, Board, BoardElement, ElementType } from "./types"

export const FORMAT = "zorel-board"
/** Stays 1: v1.1 only adds optional fields (spec 3.1), so every v1 file opens and re-saves to the same bytes. */
export const CURRENT_VERSION = 1

export class BoardFormatError extends Error {}

/** Pure `vN -> vN+1` steps, keyed by N. Empty while v1 is the only version; each step ships with fixtures. */
export const MIGRATIONS: Readonly<Record<number, (raw: Record<string, unknown>) => Record<string, unknown>>> = {}

const TYPES: ReadonlySet<string> = new Set<ElementType>(["note", "text", "rect", "ellipse", "diamond", "arrow", "freehand", "frame", "image", "embed"])
const num = (n: number): number => (Object.is(n, -0) ? 0 : n)

const end = (e: ArrowEnd | undefined): ArrowEnd | undefined => (e === undefined ? undefined : "shape" in e ? { shape: e.shape, side: e.side } : { x: num(e.x), y: num(e.y) })

/** Fixed key order: the same board always writes the same bytes, so sha256 and diffs mean something. */
export const normalize = (e: BoardElement): Record<string, unknown> => {
  const o: Record<string, unknown> = {
    id: e.id, type: e.type, x: num(e.x), y: num(e.y), w: num(e.w), h: num(e.h), rotation: num(e.rotation),
    frameId: e.frameId, style: styleOut(e), text: e.text
  }
  if (e.from !== undefined) o.from = end(e.from)
  if (e.to !== undefined) o.to = end(e.to)
  if (e.points !== undefined) o.points = e.points.map(num)
  if (e.artifactId !== undefined) o.artifactId = e.artifactId
  if (e.ref !== undefined) o.ref = refOut(e.ref)
  return Object.assign(o, extrasOut(e))
}

export const serialize = (board: Board): string =>
  `{"format":"${FORMAT}","version":${CURRENT_VERSION},"background":${JSON.stringify(board.background)},"elements":[\n` +
  board.elements.map((e) => `  ${JSON.stringify(normalize(e))}`).join(",\n") + `\n]}\n`

/** A board's elements whole, one JSON line each, for a program that compares or copies: aliases in place of ids. */
export const jsonLines = (board: Board, keep: (e: BoardElement) => boolean = () => true): string[] => {
  const { toAlias } = aliasesOf(board)
  const named = (e: ArrowEnd | undefined) => (e && "shape" in e ? { element: toAlias.get(e.shape) ?? null, side: e.side } : e)
  return board.elements.filter(keep).map((e) => {
    const { id, frameId, from, to, groupId, ...rest } = normalize(e)
    void id; void from; void to; void groupId
    return JSON.stringify({ alias: toAlias.get(e.id), frame: typeof frameId === "string" ? (toAlias.get(frameId) ?? null) : null, ...rest, ...(e.from ? { from: named(e.from) } : {}), ...(e.to ? { to: named(e.to) } : {}) })
  })
}

const fail = (m: string): never => { throw new BoardFormatError(m) }

const element = (raw: unknown, i: number): BoardElement => {
  const r = raw as Record<string, unknown>
  if (!r || typeof r !== "object") return fail(`element ${i} is not an object`)
  if (typeof r.id !== "string" || typeof r.type !== "string" || !TYPES.has(r.type)) return fail(`element ${i} has no valid id or type`)
  const n = (k: string): number => (typeof r[k] === "number" && Number.isFinite(r[k]) ? (r[k] as number) : 0)
  const el: BoardElement = {
    id: r.id, type: r.type as ElementType, x: n("x"), y: n("y"), w: n("w"), h: n("h"), rotation: n("rotation"),
    frameId: typeof r.frameId === "string" ? r.frameId : null,
    style: readStyle(r.style, r.type as ElementType),
    text: typeof r.text === "string" ? r.text : ""
  }
  if (r.from) el.from = r.from as ArrowEnd
  if (r.to) el.to = r.to as ArrowEnd
  if (Array.isArray(r.points)) el.points = r.points.filter((p): p is number => typeof p === "number")
  if (typeof r.artifactId === "string") el.artifactId = r.artifactId
  const ref = readRef(r.ref)
  if (ref && el.type === "embed") el.ref = ref
  return Object.assign(el, readExtras(r, el.type))
}

/** The words on a saved board's notes, texts and shapes, in order; none when the bytes are not a board's. */
export const boardTexts = (file: string): string[] => {
  try {
    return parseBoard(file).board.elements.flatMap((e) => (e.text.trim() ? [e.text.trim()] : []))
  } catch {
    return []
  }
}

export interface Parsed { board: Board; readOnly: boolean; notice?: string }

/** Reads a saved version. A newer version than we know opens read-only with a notice; older ones are migrated in memory. */
export const parseBoard = (input: string | unknown): Parsed => {
  let raw: Record<string, unknown>
  try { raw = (typeof input === "string" ? JSON.parse(input) : input) as Record<string, unknown> } catch { return fail("not valid JSON") }
  if (!raw || raw.format !== FORMAT) fail("not a zorel-board file")
  const version = raw.version
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) fail("bad version")
  const readOnly = (version as number) > CURRENT_VERSION
  for (let v = version as number; v < CURRENT_VERSION; v++) {
    const step = MIGRATIONS[v]
    if (!step) fail(`no migration from v${v}`)
    raw = step!(raw)
  }
  if (!Array.isArray(raw.elements)) fail("elements missing")
  const board: Board = { background: typeof raw.background === "string" ? raw.background : "default", elements: (raw.elements as unknown[]).map(element) }
  return readOnly ? { board, readOnly, notice: `Saved by a newer version (v${version}); opened read-only.` } : { board, readOnly }
}
