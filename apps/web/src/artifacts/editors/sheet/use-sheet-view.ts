// The person's view of the sheet: filters and a sort, per artifact and tab, kept in this browser (localStorage) and never
// written to the shared doc, so nobody else's screen and no agent is affected. It decides which rows the grid draws
// (`rows`); a selection and every edit keep working on real rows.
import { locale } from "@zorel/i18n"
import { EMPTY_VIEW, filterCount, isActiveFilter, isActiveView, readerOf, visibleRows, type ColumnFilter, type SheetView, type SortSpec, type Tab } from "@zorel/sheet-core"
import { useCallback, useMemo, useState } from "react"
import type { SheetModel } from "./model"
import { identityRows, rowMapOf, type RowMap } from "./row-map"

export interface ViewApi {
  readonly view: SheetView
  /** Columns that have a filter on (the chip on the tabs bar). */
  readonly filters: number
  /** A filter or a sort is on: the grid shows a view of the rows, not the rows. */
  readonly active: boolean
  readonly rows: RowMap
  /** Which columns show (the sheet's hidden ones do not). */
  readonly cols: RowMap
  /** `null` (or an empty filter) removes the column's filter. */
  setFilter(colId: string, filter: ColumnFilter | null): void
  setSort(sort: SortSpec | null): void
  clear(): void
  /** Only the filters go ("Limpar todos os filtros"); the sort stays. */
  clearFilters(): void
}

const KEY = "zorel.sheet-view"
const storeKey = (artifact: string, tab: string) => `${KEY}.${artifact}.${tab}`

const isView = (v: unknown): v is SheetView => typeof v === "object" && v !== null && typeof (v as SheetView).filters === "object" && (v as SheetView).filters !== null

function load(artifact: string, tab: string): SheetView {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storeKey(artifact, tab)) ?? "null")
    return isView(parsed) ? { filters: parsed.filters, sort: parsed.sort ?? null } : EMPTY_VIEW
  } catch {
    return EMPTY_VIEW // storage blocked or the text is not ours: start with no view
  }
}

function save(artifact: string, tab: string, view: SheetView) {
  try {
    if (isActiveView(view)) localStorage.setItem(storeKey(artifact, tab), JSON.stringify(view))
    else localStorage.removeItem(storeKey(artifact, tab))
  } catch {
    // the view still works for this session when the browser refuses to store it
  }
}

export function useSheetView(artifact: string, model: SheetModel | null, tab: Tab | null): ViewApi {
  const tabId = tab?.id ?? ""
  const [views, setViews] = useState<Record<string, SheetView>>({})
  const stored = useMemo(() => (tabId ? load(artifact, tabId) : EMPTY_VIEW), [artifact, tabId])
  const view = views[tabId] ?? stored
  const write = useCallback((next: SheetView) => {
    save(artifact, tabId, next)
    setViews((all) => ({ ...all, [tabId]: next }))
  }, [artifact, tabId])

  const revision = model?.revision
  const rows = useMemo(() => {
    if (!model || !tab) return identityRows(0)
    const shown = visibleRows(tab, readerOf(model.engine, tab), view, locale(), tab.freeze?.rows ?? 0)
    const { hiddenRows } = tab
    return rowMapOf(hiddenRows ? (shown ?? tab.rows.map((_, r) => r)).filter((r) => !hiddenRows[tab.rows[r]!]) : shown, tab.rows.length)
  }, [model, tab, view, revision, tab?.rows.length, tab?.freeze?.rows])
  const cols = useMemo(() => {
    const hidden = tab?.hiddenCols
    return rowMapOf(tab && hidden ? tab.cols.flatMap((id, c) => (hidden[id] ? [] : [c])) : null, tab?.cols.length ?? 0)
  }, [tab, revision, tab?.cols.length])

  return useMemo<ViewApi>(
    () => ({
      view,
      filters: filterCount(view),
      active: isActiveView(view),
      rows,
      cols,
      setFilter: (colId, filter) => {
        const { [colId]: _gone, ...rest } = view.filters
        write({ ...view, filters: filter && isActiveFilter(filter) ? { ...rest, [colId]: filter } : rest })
      },
      setSort: (sort) => write({ ...view, sort }),
      clear: () => write(EMPTY_VIEW),
      clearFilters: () => write({ ...view, filters: {} })
    }),
    [view, rows, cols, write]
  )
}
