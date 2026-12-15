// The sheet's find state: the query, the matching cells, the current one (selected and brought into view when it changes)
// and replace in the cells' typed text. The bar (shared/find) only draws this.
import { useDeferredValue, useEffect, useMemo, useState, type RefObject } from "react"
import { replaceAll, stepIndex } from "../../shared/find/match"
import { cellRef, findCells, type CellHit, type Finds } from "./find"
import { LOCAL } from "./live-doc"
import { single } from "./selection"
import type { GridApi } from "./use-sheet-comments"
import type { Sheet } from "./use-sheet"

export function useSheetFind(sheet: Sheet, grid: RefObject<GridApi | null>) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [matchCase, setMatchCase] = useState(false)
  const [at, setAt] = useState(0)
  /** Bumps when the person moves to a match (typing, stepping): the cell is then selected and revealed. */
  const [moved, setMoved] = useState(0)
  const typed = useDeferredValue(query)
  const { model } = sheet
  const hits = useMemo(() => (open ? findCells(model, typed, matchCase) : []), [open, model, typed, matchCase, model.revision])
  const index = hits.length === 0 ? 0 : Math.min(at, hits.length - 1)
  const here = hits[index]

  const finds = useMemo<Finds | undefined>(() => {
    if (!open || hits.length === 0) return undefined
    const own = hits.filter((hit) => hit.tab === sheet.tab.id)
    return { hits: new Set(own.map((hit) => cellRef(hit.r, hit.c))), current: here && here.tab === sheet.tab.id ? cellRef(here.r, here.c) : null }
  }, [open, hits, here, sheet.tab.id])

  // The current match is selected; one in another tab switches the tab first (the effect runs again once it has).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the person moves to another match or the tab switch lands; sheet and here are read fresh and must not reselect on every edit
  useEffect(() => {
    if (!moved || !here) return
    if (here.tab !== sheet.tab.id) sheet.selectTab(here.tab)
    sheet.select(single({ r: here.r, c: here.c }))
    if (here.tab === sheet.tab.id) grid.current?.reveal({ r: here.r, c: here.c })
  }, [moved, sheet.tab.id])

  const replaceIn = (hit: CellHit, text: string): boolean => {
    const tab = model.wb.tabs[hit.tab]
    if (!tab) return false
    const raw = model.raw(tab, hit.r, hit.c)
    const next = replaceAll(raw, query, text, { matchCase })
    return next !== raw && model.setText(tab, hit.r, hit.c, next)
  }

  return {
    open,
    query,
    matchCase,
    total: hits.length,
    at: index,
    finds,
    show: () => setOpen(true),
    close: () => (setOpen(false), setQuery(""), setAt(0), grid.current?.focus()),
    setQuery: (next: string) => (setQuery(next), setAt(0), setMoved((n) => n + 1)),
    setMatchCase: (on: boolean) => (setMatchCase(on), setAt(0), setMoved((n) => n + 1)),
    step: (by: 1 | -1) => (setAt(stepIndex(index, hits.length, by)), setMoved((n) => n + 1)),
    // A replacement that still matches (or a match that is only in the shown text) is stepped over, not retried forever.
    replaceOne: (text: string) => {
      if (!here || sheet.readOnly) return
      const done = replaceIn(here, text)
      if (!done || replaceAll(text, query, "", { matchCase }) !== text) setAt(index + 1)
    },
    replaceEvery: (text: string) => {
      if (sheet.readOnly) return
      model.doc.transact(() => {
        for (const hit of hits) replaceIn(hit, text)
      }, LOCAL)
    }
  }
}
