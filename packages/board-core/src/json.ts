import type { ArrowEnd, Board, BoardElement, ElementType } from "./types.ts"

export const FORMAT = "zorel-board"
export const CURRENT_VERSION = 1

export class BoardFormatError extends Error {}

/** Pure `vN -> vN+1` steps, keyed by N. Empty while v1 is the only version; each step ships with fixtures. */
export const MIGRATIONS: Readonly<Record<number, (raw: Record<string, unknown>) => Record<string, unknown>>> = {}

const TYPES: ReadonlySet<string> = new Set<ElementType>(["note", "text", "rect", "ellipse", "diamond", "arrow", "freehand", "frame", "image"])
const num = (n: number): number => (Object.is(n, -0) ? 0 : n)

const end = (e: ArrowEnd | undefined): ArrowEnd | undefined => (e === undefined ? undefined : "shape" in e ? { shape: e.shape, side: e.side } : { x: num(e.x), y: num(e.y) })

/** Fixed key order: the same board always writes the same bytes, so sha256 and diffs mean something. */
const normalize = (e: BoardElement): Record<string, unknown> => {
  const o: Record<string, unknown> = {
    id: e.id, type: e.type, x: num(e.x), y: num(e.y), w: num(e.w), h: num(e.h), rotation: num(e.rotation),
    frameId: e.frameId, style: { color: e.style.color }, text: e.text
  }
  if (e.from !== undefined) o.from = end(e.from)
  if (e.to !== undefined) o.to = end(e.to)
  if (e.points !== undefined) o.points = e.points.map(num)
  if (e.artifactId !== undefined) o.artifactId = e.artifactId
  return o
}

export const serialize = (board: Board): string =>
  `{"format":"${FORMAT}","version":${CURRENT_VERSION},"background":${JSON.stringify(board.background)},"elements":[\n` +
  board.elements.map((e) => `  ${JSON.stringify(normalize(e))}`).join(",\n") + `\n]}\n`

const fail = (m: string): never => { throw new BoardFormatError(m) }

const element = (raw: unknown, i: number): BoardElement => {
  const r = raw as Record<string, unknown>
  if (!r || typeof r !== "object") return fail(`element ${i} is not an object`)
  if (typeof r.id !== "string" || typeof r.type !== "string" || !TYPES.has(r.type)) return fail(`element ${i} has no valid id or type`)
  const n = (k: string): number => (typeof r[k] === "number" && Number.isFinite(r[k]) ? (r[k] as number) : 0)
  const style = r.style as { color?: unknown } | undefined
  const el: BoardElement = {
    id: r.id, type: r.type as ElementType, x: n("x"), y: n("y"), w: n("w"), h: n("h"), rotation: n("rotation"),
    frameId: typeof r.frameId === "string" ? r.frameId : null,
    style: { color: typeof style?.color === "string" ? style.color : "default" },
    text: typeof r.text === "string" ? r.text : ""
  }
  if (r.from) el.from = r.from as ArrowEnd
  if (r.to) el.to = r.to as ArrowEnd
  if (Array.isArray(r.points)) el.points = r.points.filter((p): p is number => typeof p === "number")
  if (typeof r.artifactId === "string") el.artifactId = r.artifactId
  return el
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
  let version = raw.version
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
