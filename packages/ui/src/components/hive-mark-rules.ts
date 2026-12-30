// The geometry and light of the mark drawn in honeycomb cells (hive-mark.tsx). Pure functions, so they test without a canvas.

type Point = { x: number; y: number }
/** 0 the mark's top row, 1 its middle cell, 2 its bottom row, 3 the faint field around it. */
type Tone = 0 | 1 | 2 | 3
export type MarkCell = Point & { tone: Tone; r: number; outline: Array<[number, number]> }

const W = Math.sqrt(3)
/** The mark's seven cells, in units of their radius, from the middle (shell/brand-mark.tsx draws the same Z). */
const MARK: Array<[number, number, Tone]> = [
  [-W, -1.5, 0], [0, -1.5, 0], [W, -1.5, 0],
  [W / 2, 0, 1],
  [-W, 1.5, 2], [0, 1.5, 2], [W, 1.5, 2]
]
const SMALLER = 0.84 // each big cell a little inside its place, so the seven read apart

const inside = (x: number, y: number, r: number) => Math.abs(x) <= (r * W) / 2 && Math.abs(y) <= r - Math.abs(x) / W

/** Every small cell of a panel this size, each with the part of the mark it belongs to. */
export function cellsOf(width: number, height: number, random: () => number = Math.random): MarkCell[] {
  if (!width || !height) return []
  const big = Math.min(width / 7.6, height / 6.4, 84)
  const s = (big * W) / 10 // ten to a big cell: then all seven centres fall on a small cell, and each comes out symmetric
  const row = (s * W) / 2
  const cells: MarkCell[] = []
  const rows = Math.ceil(height / 2 / row) + 1
  const columns = Math.ceil(width / 2 / s) + 1
  for (let j = -rows; j <= rows; j++) {
    for (let i = -columns; i <= columns; i++) {
      const x = width / 2 + (i + (Math.abs(j) % 2) / 2) * s
      const y = height / 2 + j * row
      const part = MARK.find(([mx, my]) => inside(x - width / 2 - mx * big, y - height / 2 - my * big, big * SMALLER))
      const outline = Array.from({ length: 6 }, (_, k): [number, number] => [x + Math.sin((k * Math.PI) / 3) * s * 0.52, y + Math.cos((k * Math.PI) / 3) * s * 0.52])
      cells.push({ x, y, tone: part ? part[2] : 3, r: random(), outline })
    }
  }
  return cells
}

/** How lit a cell is (0..1): the slow wave crossing the mark, the pointer near it, and a ring passing by. */
export function glow(cell: MarkCell, at: { t: number; level: number; pointer: Point; ring?: (Point & { reach: number }) | undefined }): number {
  const near = Math.max(0, 1 - Math.hypot(cell.x - at.pointer.x, cell.y - at.pointer.y) / 110)
  const wave = at.ring ? Math.max(0, 1 - Math.abs(Math.hypot(cell.x - at.ring.x, cell.y - at.ring.y) - at.ring.reach) / 60) : 0
  if (cell.tone === 3) return Math.min(1, 0.035 + (near * 0.3 + wave * 0.25) * (0.4 + cell.r * 0.6))
  const slow = 0.5 + 0.5 * Math.sin(cell.x * 0.012 + cell.y * 0.009 - at.t * 0.0009 + cell.r * 1.3)
  return Math.max(0.08, Math.min(1, (0.32 + slow * 0.55) * at.level + near * 0.35 + wave * 0.5 - (cell.r < 0.12 ? 0.2 : 0)))
}
