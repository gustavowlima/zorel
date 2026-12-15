import { normalize } from "./json.ts"
import type { Board, BoardElement } from "./types.ts"

/** One element change. `index` is the element's position in the board where it exists (after for adds, before for removals). */
export interface Change { id: string; before: BoardElement | null; after: BoardElement | null; index: number }
/** An undo unit: every change of one user action or one agent batch. */
export interface Command { label: string; changes: Change[] }

export const isEmpty = (c: Command): boolean => c.changes.length === 0

/** Equal by value, on the stored form (a default written out equals an absent field). */
export const sameElement = (a: BoardElement, b: BoardElement): boolean => a === b || JSON.stringify(normalize(a)) === JSON.stringify(normalize(b))

/** The command that records how `after` differs from `before` (elements compared by value). */
export const diffBoards = (label: string, before: Board, after: Board): Command => {
  const old = new Map(before.elements.map((e, i) => [e.id, { e, i }]))
  const now = new Set(after.elements.map((e) => e.id))
  const changes: Change[] = []
  before.elements.forEach((e, i) => { if (!now.has(e.id)) changes.push({ id: e.id, before: e, after: null, index: i }) })
  after.elements.forEach((e, i) => {
    const prev = old.get(e.id)
    if (!prev) changes.push({ id: e.id, before: null, after: e, index: i })
    else if (!sameElement(prev.e, e)) changes.push({ id: e.id, before: prev.e, after: e, index: i })
  })
  return { label, changes }
}

export const invert = (c: Command): Command => ({
  label: c.label,
  changes: c.changes.map((ch) => ({ id: ch.id, before: ch.after, after: ch.before, index: ch.index }))
})

export const applyCommand = (board: Board, c: Command): Board => {
  const edits = new Map(c.changes.map((ch) => [ch.id, ch]))
  const kept: BoardElement[] = []
  for (const el of board.elements) {
    const ch = edits.get(el.id)
    if (!ch) kept.push(el)
    else if (ch.before && ch.after) kept.push(ch.after)
  }
  const adds = c.changes.filter((ch) => !ch.before && ch.after).sort((a, b) => a.index - b.index)
  for (const ch of adds) kept.splice(ch.index, 0, ch.after!)
  return { ...board, elements: kept }
}

/** Per-author undo stacks: keep one History per author so an agent's moves are not undone by the person. */
export interface History { done: Command[]; undone: Command[] }
export const emptyHistory = (): History => ({ done: [], undone: [] })
const LIMIT = 200

export const commit = (h: History, c: Command): History =>
  isEmpty(c) ? h : { done: [...h.done, c].slice(-LIMIT), undone: [] }

export const undo = (h: History, board: Board): { board: Board; history: History } | null => {
  const c = h.done.at(-1)
  return c ? { board: applyCommand(board, invert(c)), history: { done: h.done.slice(0, -1), undone: [...h.undone, c] } } : null
}

export const redo = (h: History, board: Board): { board: Board; history: History } | null => {
  const c = h.undone.at(-1)
  return c ? { board: applyCommand(board, c), history: { done: [...h.done, c], undone: h.undone.slice(0, -1) } } : null
}
