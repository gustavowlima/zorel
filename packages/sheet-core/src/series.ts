// Number series for the fill handle: 1, 2 -> 3, 4, 5. Only plain numbers in an arithmetic progression continue; anything
// else (one number, text, formulas, uneven steps) repeats, which the caller does.
import type { CellValue } from "./types.ts"

const round = (n: number) => Number(n.toPrecision(12))

/**
 * The next `count` numbers after `values` (or the `count` before them when `backwards`), or null when `values` is not a
 * series of at least two numbers with one constant step. Results come back in fill order: the first is nearest the source.
 */
export function extendSeries(values: ReadonlyArray<CellValue | undefined>, count: number, backwards = false): number[] | null {
  if (values.length < 2 || !values.every((v): v is number => typeof v === "number" && Number.isFinite(v))) return null
  const step = round(values[1]! - values[0]!)
  for (let i = 2; i < values.length; i++) if (round(values[i]! - values[i - 1]!) !== step) return null
  const [edge, sign] = backwards ? [values[0]!, -1] : [values.at(-1)!, 1]
  return Array.from({ length: count }, (_, i) => round(edge + sign * step * (i + 1)))
}
