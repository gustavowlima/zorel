// The grid's keyboard as pure functions over positions (row, column): where an arrow, Home, End or a page key goes, and where
// Tab and Enter go after a commit. No DOM here; the grid hands in the size of the table and of a page.
export interface Pos { readonly r: number; readonly c: number }
export interface Dims { readonly rows: number; readonly cols: number }

const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n))
export const clampPos = (p: Pos, { rows, cols }: Dims): Pos => ({ r: clamp(p.r, rows - 1), c: clamp(p.c, cols - 1) })

type Move = (p: Pos, d: Dims, page: number, jump: boolean) => Pos

// Ctrl or Cmd with an arrow jumps to the edge of the table (a table has no gaps to jump over).
const MOVES: Readonly<Record<string, Move>> = {
  ArrowUp: (p, _d, _g, jump) => ({ r: jump ? 0 : p.r - 1, c: p.c }),
  ArrowDown: (p, d, _g, jump) => ({ r: jump ? d.rows - 1 : p.r + 1, c: p.c }),
  ArrowLeft: (p, _d, _g, jump) => ({ r: p.r, c: jump ? 0 : p.c - 1 }),
  ArrowRight: (p, d, _g, jump) => ({ r: p.r, c: jump ? d.cols - 1 : p.c + 1 }),
  Home: (p, _d, _g, jump) => ({ r: jump ? 0 : p.r, c: 0 }),
  End: (p, d, _g, jump) => ({ r: jump ? d.rows - 1 : p.r, c: d.cols - 1 }),
  PageUp: (p, _d, page) => ({ r: p.r - page, c: p.c }),
  PageDown: (p, _d, page) => ({ r: p.r + page, c: p.c })
}

export const isMoveKey = (key: string): boolean => Object.hasOwn(MOVES, key)

/** The cell a movement key leads to (the same cell at an edge); null for a key that does not move. */
export function navigate(from: Pos, key: string, dims: Dims, page = 10, jump = false): Pos | null {
  const move = Object.hasOwn(MOVES, key) ? MOVES[key] : undefined
  return move && dims.rows && dims.cols ? clampPos(move(from, dims, page, jump), dims) : null
}

/** After a commit: Enter goes down, Tab right (and to the first column of the next row at the end), Shift reverses. At the last cell it stays. */
export function advance(from: Pos, key: "Enter" | "Tab", shift: boolean, dims: Dims): Pos {
  const step = shift ? -1 : 1
  if (key === "Enter") return clampPos({ r: from.r + step, c: from.c }, dims)
  const c = from.c + step
  if (c >= 0 && c < dims.cols) return { r: from.r, c }
  const r = from.r + step
  return r < 0 || r >= dims.rows ? from : { r, c: step > 0 ? 0 : dims.cols - 1 }
}

/** A key that types into a cell: one printable character, no Ctrl, Cmd or Alt. */
export const isTyping = (e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): boolean => e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey
