// One record: a gutter with its number (and its actions), then one cell per field. A cell shows its value through
// CELLS[type].Display, or the type's editor while it is being edited; nothing here branches on the type.
import type { Field, TableRecord } from "@zorel/table-core"
import { CommentIcon, CommentPlus, More } from "@zorel/icons"
import { cx } from "@zorel/ui"
import type { CSSProperties } from "react"
import { cellOf } from "./cells"
import { GUTTER } from "./grid-styles"
import { m } from "./messages"
import { cellKey, type RemoteCells } from "./presence"
import type { Editing, Grid } from "./use-grid"
import type { RowComments } from "./use-table-comments"
import type { TableModel } from "./use-table"

/** A person's hue (0..360, from presence) as a colour: dynamic data, the one place a colour is made rather than a token read. */
const CELL = "relative flex min-w-0 items-center border-r border-border px-3 py-2 text-small leading-small select-none data-[align=end]:justify-end data-[align=end]:text-right data-[align=end]:tabular-nums data-[editing]:bg-surface data-[remote]:z-1 data-[remote]:shadow-[inset_0_0_0_2px_var(--tbl-hue)] data-[selected]:z-1 data-[selected]:shadow-[inset_0_0_0_2px_var(--color-accent)]"

const hueOf = (hue: number) => `hsl(${hue} 70% 58%)`

export const cellId = (uid: string, record: string, field: string) => `${uid}-${record}-${field}`

interface RowProps {
  readonly record: TableRecord
  readonly index: number
  readonly model: TableModel
  readonly grid: Grid
  readonly remote: RemoteCells
  readonly uid: string
  readonly template: string
  readonly comments: RowComments | null
  onMenu(at: { x: number; y: number }, record: string, field?: string): void
}

function CellView({ record, field, model, grid, remote, uid, comments }: { record: TableRecord; field: Field } & Pick<RowProps, "model" | "grid" | "remote" | "uid" | "comments">) {
  const kind = cellOf(field)
  const value = record.cells[field.id]
  const selected = grid.sel?.record === record.id && grid.sel.field === field.id
  const editing: Editing | null = selected && grid.editing?.record === record.id && grid.editing.field === field.id ? grid.editing : null
  const other = remote.cells.get(cellKey(record.id, field.id))
  const shown = value ?? kind.blank
  const Editor = kind.Editor
  const thread = comments?.marks.cells.get(cellKey(record.id, field.id))?.ids
  return (
    // biome-ignore lint/a11y/useFocusableInteractive: grid parts are not tab stops; the grid element keeps focus and points at the active cell with aria-activedescendant
    // biome-ignore lint/a11y/useSemanticElements: ARIA grid on CSS-grid divs with a sticky header and windowed rows; native table elements cannot carry this layout
    <div
      role="gridcell"
      id={cellId(uid, record.id, field.id)}
      className={CELL}
      aria-selected={selected}
      data-selected={selected || undefined}
      data-editing={editing ? "" : undefined}
      data-align={kind.align}
      data-remote={other ? "" : undefined}
      data-field={field.id}
      title={other ? m("editingBy", { name: other.name }) : undefined}
      style={other ? ({ "--tbl-hue": hueOf(other.hue) } as CSSProperties) : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        if (!selected) grid.select({ record: record.id, field: field.id })
        // A checkbox flips with one press on its box, as everywhere.
        else if (kind.toggle && (e.target as HTMLElement).closest("[data-check]") && !model.readOnly) model.actions.setCell(record.id, field.id, kind.toggle(value))
      }}
      onDoubleClick={() => grid.startEdit()}
    >
      {editing && Editor ? (
        <Editor field={field} value={value} seed={editing.seed} options={model.actions.optionsOf(field.id, record.id)} onCommit={grid.commit} onCancel={grid.cancel} />
      ) : (
        shown !== undefined && <kind.Display value={shown} field={field} />
      )}
      {thread && comments && <CommentMark ids={thread} comments={comments} label={m("commentOpenCell")} cell />}
    </div>
  )
}

const MORE = "absolute inset-0 m-auto hidden size-6 cursor-default items-center justify-center rounded-control-sm bg-control p-0 text-fg-secondary group-hover/row:inline-flex group-has-[[data-cmark]]/gutter:ml-0.75 focus-visible:inline-flex"
const MARK = "absolute inline-flex cursor-default items-center justify-center border-0 p-0"
const MARK_ROW = "top-1/2 right-0.5 size-4 -translate-y-1/2 rounded-control-sm bg-transparent text-accent-text hover:bg-accent-soft data-[active]:bg-accent-soft"
const MARK_CELL = "top-0 right-0 size-3 bg-accent opacity-75 [clip-path:polygon(0_0,100%_0,100%_100%)] hover:opacity-100 data-[active]:opacity-100"

/** A marker for the open threads on a record (gutter) or a cell (corner): accent, stronger while its thread is the active one; a click opens the thread. */
function CommentMark({ ids, comments, label, cell }: { ids: readonly string[]; comments: RowComments; label: string; cell?: boolean }) {
  const active = comments.active !== null && ids.includes(comments.active)
  return (
    <button type="button" data-cmark className={cx(MARK, cell ? MARK_CELL : MARK_ROW)} data-active={active || undefined} aria-label={label} onPointerDown={(e) => e.stopPropagation()} onClick={() => comments.open(active ? comments.active! : ids[0]!)}>
      {!cell && <CommentIcon size={12} aria-hidden />}
    </button>
  )
}

export function Row({ record, index, model, grid, remote, uid, template, comments, onMenu }: RowProps) {
  const working = remote.rows.get(record.id)
  return (
    // biome-ignore lint/a11y/useFocusableInteractive: grid parts are not tab stops; the grid element keeps focus and points at the active cell with aria-activedescendant
    // biome-ignore lint/a11y/useSemanticElements: ARIA grid on CSS-grid divs with a sticky header and windowed rows; native table elements cannot carry this layout
    <div
      role="row"
      aria-rowindex={index + 2}
      className="group/row relative grid min-h-10 border-b border-border transition-[background-color] duration-(--dur-fast) ease-out hover:bg-hover motion-reduce:transition-none data-[working]:bg-[color-mix(in_srgb,var(--tbl-hue)_12%,transparent)] data-[working]:shadow-[inset_2px_0_0_var(--tbl-hue)]"
      data-working={working ? "" : undefined}
      style={{ gridTemplateColumns: template, ...(working ? ({ "--tbl-hue": hueOf(working.hue) } as CSSProperties) : {}) }}
      onContextMenu={(e) => {
        e.preventDefault()
        onMenu({ x: e.clientX, y: e.clientY }, record.id, (e.target as HTMLElement).closest<HTMLElement>("[data-field]")?.dataset.field)
      }}
    >
      {/* biome-ignore lint/a11y/useFocusableInteractive: grid parts are not tab stops; the grid element keeps focus and points at the active cell with aria-activedescendant */}
      {/* biome-ignore lint/a11y/useSemanticElements: ARIA grid on CSS-grid divs with a sticky header and windowed rows; native table elements cannot carry this layout */}
      <div role="rowheader" className={cx(GUTTER, "bg-canvas")}>
        <span className="group-hover/row:invisible">{index + 1}</span>
        {comments?.marks.rows.get(record.id) && <CommentMark ids={comments.marks.rows.get(record.id)!.ids} comments={comments} label={m("commentOpen")} />}
        {model.readOnly && comments?.canComment && (
          <button type="button" className={MORE} aria-label={m("commentOnRecord")} onClick={() => comments.start(record.id)}>
            <CommentPlus size={14} aria-hidden />
          </button>
        )}
        {!model.readOnly && (
          <button type="button" className={MORE} aria-label={m("recordActions")} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onMenu({ x: r.left, y: r.bottom + 4 }, record.id) }}>
            <More size={14} aria-hidden />
          </button>
        )}
      </div>
      {model.fields.map((field) => (
        <CellView key={field.id} record={record} field={field} model={model} grid={grid} remote={remote} uid={uid} comments={comments} />
      ))}
      <div className={cx(CELL, "border-r-0")} aria-hidden />
    </div>
  )
}
