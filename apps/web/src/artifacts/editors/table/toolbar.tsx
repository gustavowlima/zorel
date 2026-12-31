// The bar above the grid: the view's tab, the sort it applies (with a way to drop it), then search, the fields that are shown
// and "New record". Under the frame's header the tools go up into it and the tab (the artifact's own name again) is left out. The tab is the only view in phase 1 (several views and filters come later); search is local, never saved.
import { Button, IconButton, Menu, SearchField } from "@zorel/ui"
import { ArrowDown, ArrowUp, ColumnRight, Plus, Search, Close } from "@zorel/icons"
import { useContext, useEffect, useRef } from "react"
import { createPortal } from "react-dom"
import { HeaderTools } from "../../shared/header-tools"
import { m } from "./messages"
import type { TableModel } from "./use-table"

interface Props {
  readonly model: TableModel
  readonly query: string
  readonly searching: boolean
  onQuery(q: string): void
  onSearching(open: boolean): void
  onNewRecord(): void
}

function SortChip({ model }: { model: TableModel }) {
  const key = model.view.sort[0]
  const field = key && model.table.fields.find((f) => f.id === key.field)
  if (!key || !field) return null
  const Arrow = key.dir === "asc" ? ArrowUp : ArrowDown
  return (
    <span className="inline-flex h-(--control-h-xs) items-center gap-1.5 rounded-control bg-field pr-1.5 pl-2.5 text-label whitespace-nowrap text-fg-secondary">
      <Arrow size={14} aria-hidden />
      <span>{m("sortedBy", { name: field.name })}</span>
      {!model.readOnly && (
        <button type="button" className="inline-flex size-4.5 cursor-default items-center justify-center rounded-control p-0 text-fg-muted hover:bg-control hover:text-fg" aria-label={m("sortRemove")} onClick={() => model.actions.setSort([])}>
          <Close size={12} aria-hidden />
        </button>
      )}
    </span>
  )
}

export function Toolbar({ model, query, searching, onQuery, onSearching, onNewRecord }: Props) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => void (searching && input.current?.focus()), [searching])
  const hidden = new Set(model.view.hidden)
  const header = useContext(HeaderTools)
  const tools = (
    <>
      {searching ? (
        <SearchField
          size="sm"
          label={m("search")}
          value={query}
          inputRef={input}
          onChange={onQuery}
          className="w-55"
          onKeyDown={(e) => {
            if (e.key !== "Escape") return
            onQuery("")
            onSearching(false)
          }}
          onBlur={() => !query && onSearching(false)}
        />
      ) : (
        <IconButton icon={Search} label={m("searchOpen")} onPress={() => onSearching(true)} />
      )}
      <Menu
        lead="check"
        trigger={<IconButton icon={ColumnRight} label={m("fieldsShown")} />}
        items={model.table.fields.map((f) => ({ id: f.id, label: f.name, checked: !hidden.has(f.id), disabled: model.readOnly }))}
        onAction={(id) => model.actions.setHidden(id, !hidden.has(id))}
      />
      {!model.readOnly && (
        <Button variant="primary" size="sm" onPress={onNewRecord}>
          <Plus size={14} aria-hidden />
          {m("newRecord")}
        </Button>
      )}
    </>
  )
  if (header) {
    return createPortal(
      <>
        <SortChip model={model} />
        {tools}
      </>,
      header
    )
  }
  return (
    <div className="box-border flex min-h-[calc(var(--control-h-sm)+var(--inset-card)*2)] items-center gap-2 px-(--page-pad) py-2" role="toolbar" aria-label={m("grid")}>
      <div className="flex min-w-0 items-center" role="tablist">
        <span role="tab" aria-selected className={"text-body font-medium whitespace-nowrap text-fg"}>{model.view.name}</span>
      </div>
      <span className="text-small tabular-nums text-fg-dim">{model.table.records.length}</span>
      <SortChip model={model} />
      <span className="flex-1" />
      {tools}
    </div>
  )
}
