// The sign-in backdrop is the logo's own lattice: pointy-top hexagons of radius R, and the Z of the mark is seven of
// its cells lit (top row light, the diagonal cell in the text colour, bottom row the action blue). Everything is in one
// coordinate system, so the lit cells always sit exactly on the grid.
export const R = 16
export const W = R * Math.sqrt(3) // a cell's width, and the lattice tile's
export const TILE_H = 3 * R // two rows of cells
export const COLS = 40
export const ROWS = 22 // tiles, so 44 rows of cells
export const WIDTH = W * COLS
export const HEIGHT = TILE_H * ROWS

/** The centre of the cell at a column and row: even rows sit half a cell in, odd rows on the cell edge. */
export const at = (col: number, row: number) => ({ x: W * (col + (row % 2 === 0 ? 0.5 : 0)), y: R * (1 + 1.5 * row) })

/** The edges of one tile of the lattice: a hexagon and the vertical edge that joins it to the row below. */
export const TILE_PATH = (() => {
  const x = W / 2
  const corners: Array<[number, number]> = [[x, 0], [W, R / 2], [W, 1.5 * R], [x, 2 * R], [0, 1.5 * R], [0, R / 2]]
  return `M${corners.map(([cx, cy]) => `${cx.toFixed(2)} ${cy}`).join("L")}ZM${x.toFixed(2)} ${2 * R}V${TILE_H}`
})()

/** Every cell of the lattice, row by row (index = row * COLS + col). */
export const LATTICE_CELLS: Array<{ x: number; y: number }> = Array.from({ length: ROWS * 2 * COLS }, (_, i) => at(i % COLS, Math.floor(i / COLS)))

/** How far, in lattice units, the pointer lights the cells. */
export const REACH = 8 * W

// The colour ramp of a lit cell, darkest to lightest: nothing, deep navy, the accent, then the Z's light blue.
const RAMP: Array<[number, number, number, number]> = [
  [10, 132, 255, 0],
  [8, 52, 120, 0.5],
  [10, 100, 210, 0.8],
  [10, 132, 255, 0.95],
  [122, 169, 255, 1]
]

/** The colour of a cell `distance` from the pointer, as one smooth ramp: lightest under the pointer, dark at the edge. */
export function tint(distance: number): string {
  const t = distance >= REACH ? 0 : (1 - distance / REACH) ** 1.4
  const at = t * (RAMP.length - 1)
  const i = Math.min(RAMP.length - 2, Math.floor(at))
  const [from, to] = [RAMP[i]!, RAMP[i + 1]!]
  const [r, g, b, a] = from.map((v, k) => v + (to[k]! - v) * (at - i))
  return `rgba(${Math.round(r!)},${Math.round(g!)},${Math.round(b!)},${a!.toFixed(3)})`
}

/** The indices of the cells the pointer at (x, y) can light: the rows and columns around it. */
export function nearby(x: number, y: number): number[] {
  const rows = [Math.max(0, Math.floor(((y - REACH) / R - 1) / 1.5)), Math.min(ROWS * 2 - 1, Math.ceil(((y + REACH) / R - 1) / 1.5))] as const
  const cols = [Math.max(0, Math.floor((x - REACH) / W) - 1), Math.min(COLS - 1, Math.ceil((x + REACH) / W))] as const
  const found: number[] = []
  for (let row = rows[0]; row <= rows[1]; row++) for (let col = cols[0]; col <= cols[1]; col++) found.push(row * COLS + col)
  return found
}

/** A cell's outline, a little inside the lattice's lines (the same gap the logo has). */
export function hexPoints(cx: number, cy: number): string {
  const r = R * 0.9 - 0.9
  return Array.from({ length: 6 }, (_, j) => {
    const a = ((-90 + 60 * j) * Math.PI) / 180
    return `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`
  }).join(" ")
}

export type Tone = "top" | "mid" | "bottom" | "accent" | "ghost"
export interface Cell {
  x: number
  y: number
  tone: Tone
}

// The Z, three rows from (col, row): the top and bottom rows are three cells, the diagonal cell sits between.
const Z_AT = { col: 19, row: 20 }
export const Z_CELLS: Cell[] = [
  ...[0, 1, 2].map((k): Cell => ({ ...at(Z_AT.col + k, Z_AT.row), tone: "top" })),
  { ...at(Z_AT.col + 2, Z_AT.row + 1), tone: "mid" },
  ...[0, 1, 2].map((k): Cell => ({ ...at(Z_AT.col + k, Z_AT.row + 2), tone: "bottom" }))
]

// A few neighbours barely lit, so the lattice reads as a place and not as wallpaper.
export const SCATTER: Cell[] = [
  { ...at(6, 5), tone: "accent" },
  { ...at(33, 9), tone: "ghost" },
  { ...at(12, 34), tone: "ghost" },
  { ...at(30, 38), tone: "accent" },
  { ...at(8, 20), tone: "ghost" },
  { ...at(34, 27), tone: "ghost" },
  { ...at(24, 6), tone: "accent" },
  { ...at(15, 41), tone: "ghost" }
]
