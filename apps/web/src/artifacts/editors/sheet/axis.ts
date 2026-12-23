// Rows and columns as one idea: which are hidden, and the next one that shows.
import type { Axis, Tab } from "@zorel/sheet-core"

/** A block of rows or columns, `at` 1-based as the ops take it. */
export interface Block { readonly at: number; readonly count: number }

export const isHidden = (tab: Tab, axis: Axis, i: number): boolean => !!(axis === "rows" ? tab.hiddenRows : tab.hiddenCols)?.[tab[axis][i]!]

/** The block from the first to the last hidden one in [from, to] or touching it: what "show" brings back. Null when none is hidden there. */
export function hiddenAround(tab: Tab, axis: Axis, from: number, to: number): Block | null {
  let [a, b] = [from, to]
  while (isHidden(tab, axis, a - 1)) a--
  while (isHidden(tab, axis, b + 1)) b++
  const hidden = Array.from({ length: b - a + 1 }, (_, i) => a + i).filter((i) => isHidden(tab, axis, i))
  return hidden.length ? { at: hidden[0]! + 1, count: hidden[hidden.length - 1]! - hidden[0]! + 1 } : null
}

/** The next one that shows from `i` in the direction `step`, or -1 at the end of the sheet. */
export function nextShown(tab: Tab, axis: Axis, i: number, step: 1 | -1): number {
  let k = i + step
  while (isHidden(tab, axis, k)) k += step
  return k >= 0 && k < tab[axis].length ? k : -1
}
