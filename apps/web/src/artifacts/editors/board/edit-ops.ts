// What a person's gestures do to the board, as pure functions Board -> Board (the controller commits the result as one
// transaction and one undo unit). The agent's semantic ops live in board-core; these are the direct-manipulation ones.
import { applyStyle, type Board, type BoardElement, boundsOf, byId, center, COLORS, copyExtras, type ElementType, isLocked, NOTE_SIZES, type Point, type Rect, shiftVia, SIZES, type StylePatch } from "@zorel/board-core"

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
  const rides = (e: BoardElement["from"]) => !!e && "shape" in e && moving.has(e.shape)
  return replace(board, (el) => {
    // An arrow follows its ends by itself; only a manual route's corners, when both ends move, have to go along.
    if (el.type === "arrow") return el.via && rides(el.from) && rides(el.to) ? { ...el, via: shiftVia(el.via, dx, dy) } : el
    return moving.has(el.id) ? { ...el, x: el.x + dx, y: el.y + dy } : el
  })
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
  color in COLORS ? replace(board, (el) => (ids.has(el.id) && el.type !== "frame" && !isLocked(el, board) ? { ...el, style: { color } } : el)) : board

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
  const groups = new Map<string, string>()
  for (const el of board.elements) {
    const id = copies.get(el.id)
    if (!id) continue
    const extras = copyExtras(el, groups, newId, step, step)
    const end = (e: BoardElement["from"]) => (e && "shape" in e ? (copies.has(e.shape) ? { ...e, shape: copies.get(e.shape)! } : e) : e)
    if (el.type === "arrow") {
      // An arrow comes along only when both its ends are selected; otherwise it would point at the originals.
      made.push({ ...el, ...extras, id, from: end(el.from)!, to: end(el.to)! })
      continue
    }
    made.push({ ...el, ...extras, id, x: el.x + step, y: el.y + step, frameId: el.frameId && copies.has(el.frameId) ? copies.get(el.frameId)! : el.frameId })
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

// ---- style, element props, lock and group (the selection bar, the context menu and the tool options run these)

/** Element fields beyond the style: not part of `ElementStyle`, so they have their own table of who honours them. */
export interface ElementProps { shape?: BoardElement["shape"] | undefined; route?: BoardElement["route"] | undefined; startHead?: BoardElement["startHead"] | undefined; endHead?: BoardElement["endHead"] | undefined; noteSize?: BoardElement["noteSize"] | undefined; author?: string | undefined; locked?: BoardElement["locked"] | undefined }
export type PropKey = keyof ElementProps

const SHAPE_TYPES: ReadonlyArray<ElementType> = ["rect", "ellipse", "diamond"]
const ANY_TYPE: ReadonlyArray<ElementType> = ["note", "text", "rect", "ellipse", "diamond", "arrow", "freehand", "frame", "image"]
/** Prop -> the element types that honour it. */
export const PROP_TYPES: Readonly<Record<PropKey, ReadonlyArray<ElementType>>> = { shape: SHAPE_TYPES, route: ["arrow"], startHead: ["arrow"], endHead: ["arrow"], noteSize: ["note"], author: ["note"], locked: ANY_TYPE }
export const PROP_KEYS = Object.keys(PROP_TYPES) as PropKey[]

/** The element with `key` set, or without it when `value` is undefined (an absent field means the default). */
const withField = (el: BoardElement, key: string, value: unknown): BoardElement => {
  const out = { ...el } as unknown as Record<string, unknown>
  if (value === undefined) delete out[key]
  else out[key] = value
  return out as unknown as BoardElement
}

/** Per-prop writers: a shape change converts the element to a `rect` that draws that kind; a note size sets its box. */
const PROP_WRITERS: Readonly<Record<PropKey, (el: BoardElement, v: unknown) => BoardElement>> = {
  shape: (el, v) => withField({ ...el, type: "rect" }, "shape", v === "rect" ? undefined : v),
  route: (el, v) => withField(el, "route", v === "straight" ? undefined : v),
  startHead: (el, v) => withField(el, "startHead", v === "none" ? undefined : v),
  endHead: (el, v) => withField(el, "endHead", v === "open" ? undefined : v),
  noteSize: (el, v) => {
    const size = NOTE_SIZES[(v as keyof typeof NOTE_SIZES) ?? "card"]
    return withField({ ...el, ...(size ?? {}) }, "noteSize", v === "card" ? undefined : v)
  },
  author: (el, v) => withField(el, "author", v || undefined),
  locked: (el, v) => withField(el, "locked", v)
}

/** Applies props to one element (those its type honours); used for new elements too. */
export const propsOn = (el: BoardElement, patch: ElementProps): BoardElement =>
  (Object.keys(patch) as PropKey[]).reduce((cur, k) => (PROP_TYPES[k].includes(cur.type) ? PROP_WRITERS[k](cur, patch[k]) : cur), el)

/** One change of style and props for the selected elements; locked ones are skipped (only `locked` itself reaches them). */
export const editElements = (board: Board, ids: ReadonlySet<string>, style: StylePatch, props: ElementProps = {}): Board =>
  replace(board, (el) => {
    if (!ids.has(el.id)) return el
    const { locked, ...rest } = props
    const lockPatch: ElementProps = "locked" in props ? { locked } : {}
    const open = isLocked(el, board) ? el : propsOn(applyStyle(el, style), rest)
    return propsOn(open, lockPatch)
  })

/** Unlocks everything on the board. */
export const unlockAll = (board: Board): Board => replace(board, (el) => (el.locked ? withField(el, "locked", undefined) : el))

/** Joins the selected non-arrow elements (two or more) in a new group, leaving any group they were in. */
export const groupElements = (board: Board, ids: ReadonlySet<string>, newId: () => string): Board => {
  const picked = board.elements.filter((e) => ids.has(e.id) && e.type !== "arrow")
  if (picked.length < 2) return board
  const gid = newId()
  const set = new Set(picked.map((e) => e.id))
  return replace(board, (el) => (set.has(el.id) ? { ...el, groupId: gid } : el))
}

/** Dissolves every group that holds a selected element. */
export const ungroupElements = (board: Board, ids: ReadonlySet<string>): Board => {
  const groups = new Set(board.elements.filter((e) => ids.has(e.id) && e.groupId).map((e) => e.groupId!))
  return replace(board, (el) => (el.groupId && groups.has(el.groupId) ? withField(el, "groupId", undefined) : el))
}
