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

/** How long a lit cell takes to fade out, in ms (a tenth of that with reduced motion). */
export const FADE_MS = 1250

/** How lit a cell `distance` (in pitches) from a touch is; `r` (0..1, fixed per cell) roughens the edge so it never reads as a disc. */
export const dab = (distance: number, r: number) => Math.min(1, 1.18 - distance * 0.35 + (r - 0.5) * 0.68)

/** The light a ring of radius `ring` leaves on a cell `distance` away, `s` the pitch: strongest on the ring, uneven per cell. */
export const wave = (distance: number, ring: number, s: number, r: number) => (1 - Math.abs(distance - ring) / (s * 3)) * (0.32 + r * 0.67)

/** The ramp colour for a brightness, and the opacity it is painted with. */
export const shade = (v: number) => ({ fill: RAMP[Math.min(RAMP.length - 1, Math.floor(v * 5.3))]!, alpha: Math.min(1, v * 1.6) })

/** Where the opening sweep is at progress `f` (0..1) in a panel `w` by `h`: a slow S from the left edge down to the middle. */
export const sweep = (f: number, w: number, h: number): Cell => ({
  x: w * (0.025 + 0.715 * f),
  y: h * (0.28 + 0.5 / (1 + Math.exp((f - 0.33) * 15)) + 0.08 * Math.sin(f * 6 + 0.9))
})

/** The Z, seven cells from the grid cell (col, row): three on top, one on the diagonal, three below. */
export function zCells(s: number, col: number, row: number): Array<Cell & { tone: keyof typeof Z_TONES }> {
  const top = [0, 1, 2].map((k) => ({ ...centre(s, col + k, row), tone: "top" as const }))
  const bottom = [0, 1, 2].map((k) => ({ ...centre(s, col + k, row + 2), tone: "bottom" as const }))
  return [...top, { ...centre(s, col + 2, row + 1), tone: "mid" as const }, ...bottom]
}
