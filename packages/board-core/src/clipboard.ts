// Copy and paste of elements as `zorel-board` JSON (the clipboard's text): the same bytes a saved board has, so a paste
// works within a board and between two boards (or tabs). Pure: the controller reads and writes the clipboard itself.
import { boundsOf, byId } from "./geometry.ts"
import { BoardFormatError, parseBoard, serialize } from "./json.ts"
import type { ArrowEnd, Board, BoardElement, Point } from "./types.ts"

/** More than this in one paste is refused: the clipboard is outside input. */
export const MAX_PASTE = 1000

const shapeOf = (e: ArrowEnd | undefined): string | null => (e && "shape" in e ? e.shape : null)

/**
 * The text to put on the clipboard for the selected elements: a frame brings what sits in it, an arrow comes along when
 * every glued end is on a copied shape. Null when nothing is left to copy.
 */
export const copyBoard = (board: Board, ids: ReadonlySet<string>): string | null => {
  const chosen = new Set(ids)
  for (const el of board.elements) if (el.frameId && chosen.has(el.frameId)) chosen.add(el.id)
  const ties = (el: BoardElement) => [el.from, el.to].map(shapeOf)
  // An arrow between two copied shapes comes along unasked; a selected one needs every glued end on a copied shape.
  const keep = board.elements.filter((el) => {
    if (el.type !== "arrow") return chosen.has(el.id)
    const ends = ties(el)
    return ends.every((s) => s === null || chosen.has(s)) && (chosen.has(el.id) || ends.every((s) => s !== null))
  })
  if (!keep.length) return null
  const kept = new Set(keep.map((e) => e.id))
  return serialize({ background: board.background, elements: keep.map((el) => (el.frameId && !kept.has(el.frameId) ? { ...el, frameId: null } : el)) })
}

export type PasteAt = { center: Point } | { offset: number }

/** What a paste adds: the elements with new ids (links between them kept), moved to `at`, on top of the stack. */
export const pasteBoard = (board: Board, text: string, newId: () => string, at: PasteAt): { board: Board; ids: string[] } | null => {
  let parsed: Board
  try {
    parsed = parseBoard(text).board
  } catch (e) {
    if (e instanceof BoardFormatError) return null
    throw e
  }
  if (!parsed.elements.length || parsed.elements.length > MAX_PASTE) return null
  const ids = new Map(parsed.elements.map((el) => [el.id, newId()]))
  const shapes = byId(parsed)
  const boxes = parsed.elements.map((el) => boundsOf(el, shapes)).filter((b) => !!b)
  const [x0, y0] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))]
  const [x1, y1] = [Math.max(...boxes.map((b) => b.x + b.w)), Math.max(...boxes.map((b) => b.y + b.h))]
  const [dx, dy] = "center" in at ? [at.center.x - (x0 + x1) / 2, at.center.y - (y0 + y1) / 2] : [at.offset, at.offset]
  const end = (e: ArrowEnd | undefined): ArrowEnd | undefined =>
    e === undefined ? undefined : "shape" in e ? { ...e, shape: ids.get(e.shape) ?? e.shape } : { x: e.x + dx, y: e.y + dy }
  const added: BoardElement[] = parsed.elements.map((el) => {
    const copy: BoardElement = { ...el, id: ids.get(el.id)!, frameId: el.frameId ? (ids.get(el.frameId) ?? null) : null }
    if (el.type === "arrow") {
      const [from, to] = [end(el.from), end(el.to)]
      if (from) copy.from = from
      if (to) copy.to = to
      return copy
    }
    return { ...copy, x: el.x + dx, y: el.y + dy }
  })
  return { board: { ...board, elements: [...board.elements, ...added] }, ids: added.map((e) => e.id) }
}
