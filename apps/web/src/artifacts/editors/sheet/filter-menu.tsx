// The column filter (a popover anchored to the column header): search, sort, conditions, suggestions and the values to show.
// Every change applies at once to the person's view (use-sheet-view.ts); nothing here writes to the workbook.
import { Filter, SortAsc, SortDesc } from "@zorel/icons"
import { columnKind, distinctValues, duplicateRows, EMPTY_FILTER, isActiveFilter, readerOf, type ColumnFilter as ColumnFilterValue } from "@zorel/sheet-core"
import { locale } from "@zorel/i18n"
import { Button, IconButton, MenuFooter, MenuList, MenuRow, MenuSearch, MenuSection, MenuSeparator, Popover, cx } from "@zorel/ui"
import { useMemo, useState, type KeyboardEvent } from "react"
import { ConditionList } from "./filter-conditions"
import { ValueList } from "./filter-values"
import { colName } from "./selection"
import { m } from "./messages"
import type { Sheet } from "./use-sheet"

/** The popover sits in a portal but React still bubbles its events to the grid: keep the grid's keys and pointer out of it (Esc stays, it closes the popover). */
const contain = (e: KeyboardEvent) => e.key !== "Escape" && e.stopPropagation()

function FilterBody({ sheet, c }: { sheet: Sheet; c: number }) {
  const { model, tab, view } = sheet
  const colId = tab.cols[c]!
  const keep = tab.freeze?.rows ?? 0
  const [query, setQuery] = useState("")
  const filter = view.view.filters[colId] ?? EMPTY_FILTER
  const sort = view.view.sort?.col === colId ? view.view.sort.order : null
  // biome-ignore lint/correctness/useExhaustiveDependencies: model is mutable; revision is the signal that the cells changed, so the reader must be rebuilt
  const read = useMemo(() => readerOf(model.engine, tab), [model, tab, model.revision])
  const kind = useMemo(() => columnKind(tab, colId, read, keep), [tab, colId, read, keep])
  const values = useMemo(() => distinctValues(tab, colId, read, locale(), keep), [tab, colId, read, keep])
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? values.filter((d) => d.label.toLowerCase().includes(q)) : values
  }, [values, query])
  const set = (patch: Partial<ColumnFilterValue>) => view.setFilter(colId, { ...filter, ...patch })
  const duplicates = duplicateRows(values)
  const name = colName(c)
  const sortBy = (order: "asc" | "desc") => () => view.setSort(sort === order ? null : { col: colId, order })
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a display:contents wrapper that only stops events from bubbling out of the portal to the grid; it is not a control
    <div className="contents" onKeyDown={contain} onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()} onCopy={(e) => e.stopPropagation()} onCut={(e) => e.stopPropagation()} onPaste={(e) => e.stopPropagation()}>
      <MenuList label={m("filterColumn", { name })} role="group">
        <MenuSearch label={m("filterSearch", { name })} autoFocus value={query} onChange={setQuery} />
        <MenuSection>{m("filterSort")}</MenuSection>
        <MenuRow icon={SortAsc} label={m("filterSortAsc")} checked={sort === "asc"} onPress={sortBy("asc")} />
        <MenuRow icon={SortDesc} label={m("filterSortDesc")} checked={sort === "desc"} onPress={sortBy("desc")} />
        <MenuSeparator />
        <MenuSection>{m("filterSection")}</MenuSection>
        <ConditionList kind={kind} conditions={filter.conditions} onChange={(conditions) => set({ conditions })} />
        <MenuSeparator />
        <MenuSection>{m("filterSuggestions")}</MenuSection>
        <MenuRow lead="check" label={m("filterDuplicates")} trailing={duplicates} checked={filter.duplicates} onPress={() => set({ duplicates: !filter.duplicates })} />
        <MenuSeparator />
        <MenuSection>{m("filterValues")}</MenuSection>
        <ValueList values={shown} hidden={new Set(filter.hidden)} onChange={(hidden) => set({ hidden })} />
        <MenuFooter>
          <Button variant="ghost" size="sm" isDisabled={!isActiveFilter(filter) && !sort} onPress={() => (view.setFilter(colId, null), sort && view.setSort(null))}>
            {m("filterClear")}
          </Button>
        </MenuFooter>
      </MenuList>
    </div>
  )
}

export interface ColumnFilterProps {
  readonly sheet: Sheet
  readonly c: number
  readonly open: boolean
  onOpenChange(open: boolean): void
}

/** The small button in a column header and the popover it opens. Shown on hover; always shown while the column is filtered or sorted. */
export function ColumnFilter({ sheet, c, open, onOpenChange }: ColumnFilterProps) {
  const colId = sheet.tab.cols[c]!
  const { filters, sort } = sheet.view.view
  const filtered = !!filters[colId] && isActiveFilter(filters[colId]!)
  const order = sort?.col === colId ? sort.order : null
  const on = filtered || order !== null || open
  const icon = filtered || order === null ? Filter : order === "asc" ? SortAsc : SortDesc
  return (
    <span data-sheet-hook="filter" data-on={on ? "" : undefined} data-filtered={filtered ? "" : undefined} className="absolute top-1/2 right-1.5 z-1 -translate-y-1/2 opacity-0 group-hover/head:opacity-100 focus-within:opacity-100 data-[on]:opacity-100">
      <Popover
        isOpen={open}
        onOpenChange={onOpenChange}
        label={m("filterColumn", { name: colName(c) })}
        placement="bottom start"
        body="menu"
        className="w-72 max-w-[calc(100vw-1rem)]"
        trigger={<IconButton icon={icon} iconSize={14} label={m("filterColumn", { name: colName(c) })} className={cx("size-5 rounded-tag", filtered && "bg-accent-soft text-accent-text")} />}
      >
        <FilterBody sheet={sheet} c={c} />
      </Popover>
    </span>
  )
}
