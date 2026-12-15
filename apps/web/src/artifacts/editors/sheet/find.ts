// Find in the sheet: the cells (of every tab) whose shown text or whose typed text (the formula) holds the query. Pure over
// the model; it reads the sparse cell table, not every row and column, so an empty sheet of 20,000 rows costs nothing.
import { findAll, MAX_MATCHES } from "../../shared/find/match"
import type { SheetModel } from "./model"

export interface CellHit {
  readonly tab: string
  readonly r: number
  readonly c: number
}

export interface Finds {
  /** `${r}:${c}` of the matching cells of the tab on screen. */
  readonly hits: ReadonlySet<string>
  readonly current: string | null
}

export const cellRef = (r: number, c: number): string => `${r}:${c}`

/** The matching cells, tab by tab in the tabs' order, then by row, then by column; capped at MAX_MATCHES. */
export function findCells(model: SheetModel, query: string, matchCase: boolean): CellHit[] {
  if (query === "") return []
  const out: CellHit[] = []
  for (const id of model.wb.tabOrder) {
    const tab = model.wb.tabs[id]
    if (!tab) continue
    const rowAt = new Map(tab.rows.map((rowId, i) => [rowId, i]))
    const colAt = new Map(tab.cols.map((colId, i) => [colId, i]))
    const found: CellHit[] = []
    for (const key of Object.keys(tab.cells)) {
      const [rowId, colId] = key.split(":")
      const r = rowAt.get(rowId ?? ""), c = colAt.get(colId ?? "")
      if (r === undefined || c === undefined) continue
      const holds = (text: string | undefined) => !!text && findAll(text, query, { matchCase }, 1).length > 0
      if (holds(model.view(tab, r, c)?.text) || holds(model.raw(tab, r, c))) found.push({ tab: id, r, c })
    }
    found.sort((a, b) => a.r - b.r || a.c - b.c)
    out.push(...found)
    if (out.length >= MAX_MATCHES) return out.slice(0, MAX_MATCHES)
  }
  return out
}
