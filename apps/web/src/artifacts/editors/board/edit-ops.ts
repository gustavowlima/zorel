// What a person's gestures do to the board, as pure functions Board -> Board (the controller commits the result as one
// transaction and one undo unit). The agent's semantic ops live in board-core; these are the direct-manipulation ones.
import { type Board, type BoardElement, boundsOf, byId, center, COLORS, type ElementType, type Point, type Rect, SIZES } from "@zorel/board-core"

const replace = (board: Board, f: (el: BoardElement) => BoardElement): Board => ({ ...board, elements: board.elements.map(f) })

export const newElement = (type: ElementType, r: Rect, id: string, text = ""): BoardElement => ({
  id, type, x: r.x, y: r.y, w: r.w, h: r.h, rotation: 0, frameId: null, style: { color: type === "note" ? "yellow" : "default" }, text
})

/** The default box of a type centred on a point (a click with a shape tool). */
export const defaultBox = (type: ElementType, at: Point): Rect => {
  const s = SIZES[type] ?? { w: 160, h: 100 }
  return { x: at.x - s.w / 2, y: at.y - s.h / 2, w: s.w, h: s.h }
}

export const rectOf = (a: Point, b: Point): Rect => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) })

/** Moves elements; a frame takes the elements inside it along unless they are moved themselves. Arrows follow their shapes. */
export const moveElements = (board: Board, ids: ReadonlySet<string>, dx: number, dy: number): Board => {
  const moving = new Set(ids)
  for (const el of board.elements) if (el.frameId && ids.has(el.frameId)) moving.add(el.id)
  return replace(board, (el) => (moving.has(el.id) && el.type !== "arrow" ? { ...el, x: el.x + dx, y: el.y + dy } : el))
}

/** After a drop: each moved shape belongs to the topmost frame holding its centre, or to none. */
export const reparent = (board: Board, ids: ReadonlySet<string>): Board => {
  const frames = board.elements.filter((e) => e.type === "frame")
  return replace(board, (el) => {
    if (!ids.has(el.id) || el.type === "frame" || el.type === "arrow") return el
    const c = center(el)
    const home = [...frames].reverse().find((f) => c.x >= f.x && c.x <= f.x + f.w && c.y >= f.y && c.y <= f.y + f.h)
    return (home?.id ?? null) === el.frameId ? el : { ...el, frameId: home?.id ?? null }
  })
}

export const resizeElement = (board: Board, id: string, r: Rect): Board => replace(board, (el) => (el.id === id ? { ...el, x: r.x, y: r.y, w: r.w, h: r.h } : el))

export const setText = (board: Board, id: string, text: string): Board => replace(board, (el) => (el.id === id ? { ...el, text } : el))

export const setColor = (board: Board, ids: ReadonlySet<string>, color: string): Board =>
  color in COLORS ? replace(board, (el) => (ids.has(el.id) && el.type !== "frame" ? { ...el, style: { color } } : el)) : board

/** Removes elements and the arrows tied to them; what sat in a removed frame stays, free. */
export const removeElements = (board: Board, ids: ReadonlySet<string>): Board => ({
  ...board,
  elements: board.elements
    .filter((e) => !ids.has(e.id) && !(e.type === "arrow" && [e.from, e.to].some((end) => end && "shape" in end && ids.has(end.shape))))
    .map((e) => (e.frameId && ids.has(e.frameId) ? { ...e, frameId: null } : e))
})

/** Copies of the elements, a step down and right; arrows between copied shapes join the copies. Returns the new ids. */
export const duplicate = (board: Board, ids: ReadonlySet<string>, newId: () => string, step = 24): { board: Board; ids: string[] } => {
  const copies = new Map<string, string>()
  const joins = (el: BoardElement) => el.type === "arrow" && [el.from, el.to].every((e) => e && "shape" in e && ids.has(e.shape))
  for (const el of board.elements) if (ids.has(el.id) || joins(el)) copies.set(el.id, newId())
  const made: BoardElement[] = []
  for (const el of board.elements) {
    const id = copies.get(el.id)
    if (!id) continue
    const end = (e: BoardElement["from"]) => (e && "shape" in e ? (copies.has(e.shape) ? { ...e, shape: copies.get(e.shape)! } : e) : e)
    if (el.type === "arrow") {
      // An arrow comes along only when both its ends are selected; otherwise it would point at the originals.
      made.push({ ...el, id, from: end(el.from)!, to: end(el.to)! })
      continue
    }
    made.push({ ...el, id, x: el.x + step, y: el.y + step, frameId: el.frameId && copies.has(el.frameId) ? copies.get(el.frameId)! : el.frameId })
  }
  return { board: { ...board, elements: [...board.elements, ...made] }, ids: made.map((e) => e.id) }
}

/** The box around a set of elements (arrows included through their ends). */
export const boxOf = (board: Board, ids: ReadonlySet<string>): Rect | null => {
  const shapes = byId(board)
  const boxes = board.elements.filter((e) => ids.has(e.id)).map((e) => boundsOf(e, shapes)).filter((b): b is Rect => !!b)
  if (!boxes.length) return null
  const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y))
  return { x: x0, y: y0, w: Math.max(...boxes.map((b) => b.x + b.w)) - x0, h: Math.max(...boxes.map((b) => b.y + b.h)) - y0 }
}

/** A freehand stroke from world points: relative to its box, thinned so a long stroke stays small. */
export const strokeOf = (pts: readonly Point[], id: string, minGap: number): BoardElement | null => {
  const kept = pts.filter((p, i) => i === 0 || i === pts.length - 1 || Math.hypot(p.x - pts[i - 1]!.x, p.y - pts[i - 1]!.y) >= minGap)
  if (kept.length < 2) return null
  const box = rectOf({ x: Math.min(...kept.map((p) => p.x)), y: Math.min(...kept.map((p) => p.y)) }, { x: Math.max(...kept.map((p) => p.x)), y: Math.max(...kept.map((p) => p.y)) })
  return { ...newElement("freehand", box, id), points: kept.flatMap((p) => [Math.round((p.x - box.x) * 10) / 10, Math.round((p.y - box.y) * 10) / 10]) }
}
