// Align and distribute (spec 5.6): pure, over the selected elements' boxes. They return the new top-left of each element; `moveBoard`
// applies them (a frame takes the children that do not move on their own). Arrows follow their shapes, locked elements stay.
import { isLocked } from "./lock.ts"
import { union } from "./geometry.ts"
import type { Board, BoardElement, Point } from "./types.ts"

type Axis = "x" | "y"
type Size = "w" | "h"

const ALIGN: Readonly<Record<string, (box: { x: number; y: number; w: number; h: number }, e: BoardElement) => Partial<Point>>> = {
  "align-left": (b) => ({ x: b.x }),
  "align-center": (b, e) => ({ x: b.x + (b.w - e.w) / 2 }),
  "align-right": (b, e) => ({ x: b.x + b.w - e.w }),
  "align-top": (b) => ({ y: b.y }),
  "align-middle": (b, e) => ({ y: b.y + (b.h - e.h) / 2 }),
  "align-bottom": (b, e) => ({ y: b.y + b.h - e.h })
}
const DISTRIBUTE: Readonly<Record<string, [Axis, Size]>> = { "distribute-h": ["x", "w"], "distribute-v": ["y", "h"] }

/** Every layout this module answers to: the ops' `arrange.layout` and the toolbar share the list. */
export const ALIGN_LAYOUTS: readonly string[] = [...Object.keys(ALIGN), ...Object.keys(DISTRIBUTE)]

const movable = (els: ReadonlyArray<BoardElement>, board: Pick<Board, "elements">): BoardElement[] => els.filter((e) => e.type !== "arrow" && !isLocked(e, board))

/** New top-left per element (only the ones that move). Distribute needs 3 or more; fewer answer with nothing. */
export const alignTargets = (els: ReadonlyArray<BoardElement>, layout: string, board: Pick<Board, "elements">): Map<string, Point> => {
  const out = new Map<string, Point>()
  const list = movable(els, board)
  const box = union(list)
  const align = ALIGN[layout]
  const dist = DISTRIBUTE[layout]
  if (!box) return out
  if (align) {
    for (const e of list) out.set(e.id, { x: e.x, y: e.y, ...align(box, e) })
  } else if (dist && list.length >= 3) {
    const [a, s] = dist
    const sorted = [...list].sort((p, q) => p[a] - q[a] || (p.id < q.id ? -1 : 1))
    const gap = (box[s === "w" ? "w" : "h"] - sorted.reduce((t, e) => t + e[s], 0)) / (sorted.length - 1)
    let at = box[a]
    for (const e of sorted) { out.set(e.id, { x: e.x, y: e.y, [a]: at } as Point); at += e[s] + gap }
  }
  return out
}

/** Moves elements to the targets; a frame carries the children that are not targets themselves. */
export const moveBoard = (board: Board, targets: ReadonlyMap<string, Point>): Board => {
  const delta = new Map<string, Point>()
  for (const e of board.elements) { const t = targets.get(e.id); if (t) delta.set(e.id, { x: t.x - e.x, y: t.y - e.y }) }
  return {
    ...board,
    elements: board.elements.map((e) => {
      const own = delta.get(e.id)
      const carried = !own && e.frameId ? delta.get(e.frameId) : undefined
      const d = own ?? carried
      return d && (d.x !== 0 || d.y !== 0) ? { ...e, x: e.x + d.x, y: e.y + d.y } : e
    })
  }
}

export const alignBoard = (board: Board, ids: ReadonlySet<string>, layout: string): Board =>
  moveBoard(board, alignTargets(board.elements.filter((e) => ids.has(e.id)), layout, board))
