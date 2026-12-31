// Read-side summaries: the outline an agent reads first and the cell diff of two workbooks (version Diff, agent summary).
import type { Engine } from "./formula/engine"
import { a1Of, positionOf } from "./workbook"
import { cellKey, isError, type Cell, type Tab, type Workbook } from "./types"

export type TabOutline = { name: string; rows: number; cols: number; cells: number; /** cells that carry a style (bold, colour, format...) */ styled: number; used: string | null; header: string[] }

/** A1 bounds of the cells that hold something, or null. */
export function usedRange(tab: Tab): { r1: number; c1: number; r2: number; c2: number } | null {
  const rows = new Map(tab.rows.map((id, i) => [id, i]))
  const cols = new Map(tab.cols.map((id, i) => [id, i]))
  let box: { r1: number; c1: number; r2: number; c2: number } | null = null
  for (const k of Object.keys(tab.cells)) {
    const [rowId, colId] = k.split(":") as [string, string]
    const [r, c] = [rows.get(rowId), cols.get(colId)]
    if (r === undefined || c === undefined) continue
    box = box ? { r1: Math.min(box.r1, r), c1: Math.min(box.c1, c), r2: Math.max(box.r2, r), c2: Math.max(box.c2, c) } : { r1: r, c1: c, r2: r, c2: c }
  }
  return box
}

/** One entry per tab: size, used range and the first row's text (a likely header). Pass an engine for computed headers. */
export function outline(wb: Workbook, engine?: Engine): TabOutline[] {
  return wb.tabOrder.map((id) => {
    const tab = wb.tabs[id]!
    const box = usedRange(tab)
    const header: string[] = []
    if (box) {
      for (let c = box.c1; c <= box.c2 && header.length < 30; c++) {
        const cell = tab.cells[cellKey(tab.rows[box.r1]!, tab.cols[c]!)]
        const v = cell?.f !== undefined && engine ? engine.value(id, tab.rows[box.r1]!, tab.cols[c]!) : cell?.v
        header.push(v === undefined || v === null ? "" : isError(v) ? v.error : String(v))
      }
    }
    return { name: tab.name, rows: tab.rows.length, cols: tab.cols.length, cells: Object.keys(tab.cells).length, styled: Object.values(tab.cells).filter((c) => c.s !== undefined).length, used: box ? `${a1Of(box.r1, box.c1)}:${a1Of(box.r2, box.c2)}` : null, header }
  })
}

export type CellChange = { tab: string; a1: string; before?: Cell; after?: Cell }
export type WorkbookDiff = { tabsAdded: string[]; tabsRemoved: string[]; tabsRenamed: { from: string; to: string }[]; changes: CellChange[] }

const same = (a: Cell | undefined, b: Cell | undefined) => a?.v === b?.v && a?.f === b?.f && a?.s === b?.s

/** What changed from `a` to `b`, by stable ids (an inserted row is not a change to the cells below it). */
export function diffWorkbooks(a: Workbook, b: Workbook): WorkbookDiff {
  const out: WorkbookDiff = { tabsAdded: [], tabsRemoved: [], tabsRenamed: [], changes: [] }
  for (const id of b.tabOrder) if (!a.tabs[id]) out.tabsAdded.push(b.tabs[id]!.name)
  for (const id of a.tabOrder) {
    const [ta, tb] = [a.tabs[id]!, b.tabs[id]]
    if (!tb) { out.tabsRemoved.push(ta.name); continue }
    if (ta.name !== tb.name) out.tabsRenamed.push({ from: ta.name, to: tb.name })
    const where = (tab: Tab, k: string) => {
      const [rowId, colId] = k.split(":") as [string, string]
      const [r, c] = [positionOf(tab.rows, rowId), positionOf(tab.cols, colId)]
      return r < 0 || c < 0 ? undefined : a1Of(r, c)
    }
    for (const k of new Set([...Object.keys(ta.cells), ...Object.keys(tb.cells)])) {
      const [before, after] = [ta.cells[k], tb.cells[k]]
      if (same(before, after)) continue
      const a1 = where(tb, k) ?? where(ta, k)
      if (a1) out.changes.push({ tab: tb.name, a1, ...(before ? { before } : {}), ...(after ? { after } : {}) })
    }
  }
  return out
}
