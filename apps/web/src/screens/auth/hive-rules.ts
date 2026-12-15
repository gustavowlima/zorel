// The geometry and colour of the sign-in backdrop: a honeycomb of small pointy-top cells, drawn on a canvas, where the
// cells around the pointer light up on a ramp from deep navy to pale cyan. Pure functions, so they test without a canvas.

export type Cell = { x: number; y: number }

/** Light-blue, white and accent: the three tones of the logo's Z. */
export const Z_TONES = { top: "#83baff", mid: "#ffffff", bottom: "#008aff" } as const

/** The ramp a lit cell steps through, darkest (far from the pointer) to lightest (under it). */
export const RAMP = ["#082481", "#053fc4", "#0064f9", "#0096ff", "#4bbaff", "#bdeaff"] as const

/** The cell pitch for a panel this wide: fine on every screen, never under 11px or over 18px. */
export const pitch = (width: number) => Math.max(11, Math.min(18, width / 104))

/** The row spacing of a lattice with this pitch. */
export const rowStep = (s: number) => (s * Math.sqrt(3)) / 2

/** The centre of the cell at a column and row: odd rows sit half a cell to the left. */
export const centre = (s: number, col: number, row: number): Cell => ({ x: (col - (row % 2) / 2) * s, y: row * rowStep(s) })

/** The outline of a cell, a touch smaller than the pitch so a thin gap shows between neighbours. */
export const outline = (c: Cell, s: number): Array<[number, number]> =>
  Array.from({ length: 6 }, (_, k) => [c.x + Math.sin((k * Math.PI) / 3) * s * 0.52, c.y + Math.cos((k * Math.PI) / 3) * s * 0.52])

/** How lit a cell `distance` (in pitches) from the pointer is: 1 under it, 0 at the radius, eased between. */
export const power = (distance: number, radius: number) => Math.min(1, Math.max(0, (radius - distance) / (radius - 0.55))) ** 1.45

/** The ramp colour for a power, and the opacity it is painted with. */
export const shade = (v: number) => ({ fill: RAMP[Math.min(RAMP.length - 1, Math.floor(v * (RAMP.length - 0.7)))]!, alpha: Math.min(1, v * 1.8) })

/** The Z, seven cells from the grid cell (col, row): three on top, one on the diagonal, three below. */
export function zCells(s: number, col: number, row: number): Array<Cell & { tone: keyof typeof Z_TONES }> {
  const top = [0, 1, 2].map((k) => ({ ...centre(s, col + k, row), tone: "top" as const }))
  const bottom = [0, 1, 2].map((k) => ({ ...centre(s, col + k, row + 2), tone: "bottom" as const }))
  return [...top, { ...centre(s, col + 2, row + 1), tone: "mid" as const }, ...bottom]
}
