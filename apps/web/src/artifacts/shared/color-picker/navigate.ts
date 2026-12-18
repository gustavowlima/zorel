// Arrow-key movement over the swatch rows of the picker. `sizes` is the length of each row (a radiogroup) from top to
// bottom; Left/Right move inside a row (wrapping), Up/Down move to the next row at the same column (clamped).
export interface Spot { row: number; col: number }

export const moveFocus = (sizes: readonly number[], at: Spot, key: string): Spot | null => {
  const len = sizes[at.row]
  if (len === undefined) return null
  const horizontal: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowLeft: -1 }
  const vertical: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 }
  if (key in horizontal) return { row: at.row, col: (at.col + horizontal[key]! + len) % len }
  if (key === "Home") return { row: at.row, col: 0 }
  if (key === "End") return { row: at.row, col: len - 1 }
  if (key in vertical) {
    const row = at.row + vertical[key]!
    const to = sizes[row]
    return to === undefined || to === 0 ? null : { row, col: Math.min(at.col, to - 1) }
  }
  return null
}
