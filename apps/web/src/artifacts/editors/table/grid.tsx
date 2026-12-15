// The grid: a `role="grid"` scroller holding a sticky header and the records. Rows have the height their content needs (long
// text wraps), so they are windowed by the shared VirtualRows (measured as they mount) once a table is longer than a screen.
// The grid has focus and names the active cell with aria-activedescendant; cells never take focus themselves.
import { EmptyState, Button } from "@zorel/ui"
import type { Field, TableRecord } from "@zorel/table-core"
import { Plus } from "@zorel/icons"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import { VirtualRows } from "../../../components/virtual-rows"
import { Header } from "./header"
import { clampWidth, templateOf, totalWidth, widthOf } from "./field-types"
import { m } from "./messages"
import type { RemoteCells } from "./presence"
import { Row, cellId } from "./row"
import type { Grid as GridState } from "./use-grid"
import type { RowComments } from "./use-table-comments"
import type { TableModel } from "./use-table"

const PAGE = 12 // rows a Page key moves when the real count is not known
const ESTIMATE = 41 // a one-line row: min height plus its divider

export interface GridProps {
  readonly model: TableModel
  readonly rows: readonly TableRecord[]
  readonly grid: GridState
  readonly remote: RemoteCells
  readonly comments: RowComments | null
  /** What the empty body says when there is a search in effect. */
  readonly query: string
  onClearSearch(): void
  onNewRecord(): void
  onMenu(at: { x: number; y: number }, target: { kind: "record"; id: string; field?: string } | { kind: "field"; id: string }): void
  onField(field: Field, anchor: HTMLElement): void
  onAddField(anchor: HTMLElement): void
}

export function Grid({ model, rows, grid, remote, comments, query, onClearSearch, onNewRecord, onMenu, onField, onAddField }: GridProps) {
  const uid = useId()
  const scroller = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ field: string; w: number } | null>(null)
  const { fields, view } = model
  const widths = useMemo(() => fields.map((f) => (drag?.field === f.id ? drag.w : widthOf(f, view.widths))), [fields, view.widths, drag])
  const template = templateOf(widths)
  const active = grid.sel ? cellId(uid, grid.sel.record, grid.sel.field) : undefined

  // The grid has focus unless a cell is being typed into; when the editor goes away (it unmounts with the focus in it) it gets it back.
  const typing = useRef(false)
  useEffect(() => {
    if (typing.current && !grid.editing) scroller.current?.focus({ preventScroll: true })
    typing.current = !!grid.editing
  }, [grid.editing])

  // The selected cell stays in view (the list handles the rows it has not mounted; this handles columns and short tables).
  useEffect(() => {
    if (active) document.getElementById(active)?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [active])

  const body =
    rows.length === 0 ? (
      query ? (
        <EmptyState compact scene="tasks" title={m("noMatch", { q: query })} hint={m("noMatchHint")} action={<Button size="sm" onPress={onClearSearch}>{m("clearSearch")}</Button>} />
      ) : fields.length === 0 ? (
        <EmptyState compact scene="artifacts" title={m("emptyFields")} />
      ) : (
        <EmptyState
          compact
          scene="artifacts"
          title={m("emptyTitle")}
          hint={m("emptyHint")}
          action={
            model.readOnly ? undefined : (
              <Button size="sm" onPress={onNewRecord}>
                <Plus size={14} aria-hidden />
                {m("newRecord")}
              </Button>
            )
          }
        />
      )
    ) : (
      <VirtualRows
        items={rows}
        getKey={(r) => r.id}
        estimate={ESTIMATE}
        rowRole="none"
        rowClassName="block"
        reveal={grid.reveal}
        label={m("grid")}
        render={(record, index) => <Row record={record} index={index} model={model} grid={grid} remote={remote} uid={uid} template={template} comments={comments} onMenu={(at, id, field) => onMenu(at, { kind: "record", id, ...(field && { field }) })} />}
      />
    )

  return (
    // biome-ignore lint/a11y/useSemanticElements: ARIA grid on CSS-grid divs with a sticky header and windowed rows; native table elements cannot carry this layout
    <div
      ref={scroller}
      role="grid"
      aria-label={m("grid")}
      aria-rowcount={rows.length + 1}
      aria-colcount={fields.length + 1}
      aria-activedescendant={active}
      aria-readonly={model.readOnly || undefined}
      tabIndex={0}
      className="tbl-scroll relative min-h-0 flex-1 scroll-pt-(--control-h) scroll-pl-12 overflow-auto overscroll-contain border-t border-border outline-none"
      onKeyDown={grid.onKeyDown}
    >
      <div className="relative" style={{ minWidth: totalWidth(widths) }}>
        <Header
          fields={fields}
          widths={widths}
          sort={view.sort}
          readOnly={model.readOnly}
          template={template}
          onWidth={(field, px) => setDrag(px === null ? null : { field, w: px })}
          onCommitWidth={(field, px) => model.actions.setWidth(field, clampWidth(px))}
          onOpen={onField}
          onMenu={(at, field) => onMenu(at, { kind: "field", id: field.id })}
          onAdd={onAddField}
        />
        {body}
      </div>
    </div>
  )
}

export { PAGE }
