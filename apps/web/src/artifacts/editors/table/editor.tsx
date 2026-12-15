// The table editor (spec 044, data tables): fills the shell's body. A toolbar, the grid, the field panel and the confirm
// dialogs. All state is in `useTable` (the doc) and `useGrid` (selection and edit); this file joins them and draws the menus
// from the `menus` table.
import type { SelectionContext } from "@zorel/client"
import { Banner, CenterSpinner, ConfirmDialog, type FloatingAnchor } from "@zorel/ui"
import { visibleRecords, type Field } from "@zorel/table-core"
import { useEffect, useMemo, useState } from "react"
import { ErrorStrip } from "../chrome"
import { useAskAgent } from "../../shared/use-ask-agent"
import type { EditorProps } from "../../shell/types"
import { ACTIONS } from "./actions"
import { draftOf, searchRows } from "./draft"
import { valuesIn } from "./edits"
import { FieldPanel, type PanelTarget } from "./field-panel"
import { typeName } from "./field-types"
import { Grid, PAGE } from "./grid"
import { m } from "./messages"
import { usePublishSelection, useRemote } from "./presence"
import { Toolbar } from "./toolbar"
import { useGrid } from "./use-grid"
import { useTable, type TableModel } from "./use-table"
import { useTableComments } from "./use-table-comments"
import "../../shared/palette.css"

type Pending =
  | { readonly kind: "delete-field"; readonly field: Field; readonly n: number }
  | { readonly kind: "retype"; readonly field: Field; readonly type: string; readonly dropped: number; readonly total: number }

export function TableEditor({ artifact, room, readOnly, onSelection, onMenu, onAsk }: EditorProps) {
  const { publish } = useAskAgent({ onSelection, onAsk })
  const model = useTable(room, readOnly)
  if (!model) return <CenterSpinner label={m("loading")} />
  return <Loaded model={model} artifact={artifact} room={room} publish={publish} onMenu={onMenu} />
}

interface LoadedProps extends Pick<EditorProps, "artifact" | "room" | "onMenu"> {
  readonly model: TableModel
  readonly publish: (ctx: SelectionContext | null) => void
}

function Loaded({ model, artifact, room, publish, onMenu }: LoadedProps) {
  const [query, setQuery] = useState("")
  const [searching, setSearching] = useState(false)
  const [panel, setPanel] = useState<{ target: PanelTarget; anchor: FloatingAnchor } | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const rows = useMemo(() => searchRows(visibleRecords(model.table, model.view), model.fields, query), [model.table, model.view, model.fields, query])
  const grid = useGrid(model, rows, PAGE)
  const remote = useRemote(room)
  const comments = useTableComments(model, rows, grid, () => setQuery(""))
  usePublishSelection(room, grid.sel)

  // What "Pedir ao agente" sends: the selected record as text, the field as the label.
  // biome-ignore lint/correctness/useExhaustiveDependencies: publishes when the selected record or field changes; the model and artifact are read fresh and must not republish on every edit
  useEffect(() => {
    const record = grid.sel && model.table.records.find((r) => r.id === grid.sel!.record)
    const field = grid.sel && model.fields.find((f) => f.id === grid.sel!.field)
    publish(record && field ? { artifactId: artifact.id, kind: "table", version: artifact.currentVersion, label: field.name, target: record.id, excerpt: model.fields.map((f) => `${f.name}: ${draftOf(f, record.cells[f.id])}`).join("; ").slice(0, 4000) } : null)
  }, [grid.sel?.record, grid.sel?.field])

  const newRecord = () => {
    const id = model.actions.addRecord()
    if (id) {
      setQuery("")
      grid.focusRecord(id)
    }
  }
  const askDeleteField = (id: string) => {
    const field = model.table.fields.find((f) => f.id === id)
    if (!field) return
    const n = valuesIn(model.table, id)
    if (n === 0) model.actions.removeField(id)
    else setPending({ kind: "delete-field", field, n })
  }
  const askRetype = (field: Field, type: string) => {
    const plan = model.actions.planRetype(field.id, type)
    if (!plan) return
    if (plan.dropped === 0) model.actions.retypeField(field.id, type)
    else setPending({ kind: "retype", field, type, ...plan })
  }
  const openMenu = (at: { x: number; y: number }, target: { kind: "record"; id: string; field?: string } | { kind: "field"; id: string }) => {
    const name = target.kind === "field" ? (model.table.fields.find((f) => f.id === target.id)?.name ?? "") : String(rows.findIndex((r) => r.id === target.id) + 1)
    onMenu({ ...at, menu: target.kind, target: target.kind === "record" ? [...(comments?.canComment ? ["comment"] : []), ...(target.field ? ["cell"] : [])].join("+") : name, label: target.kind === "field" ? m("columnHeader", { name }) : m("recordMenu", { n: name }), onAction: (id) => ACTIONS[id]?.({ model, id: target.id, field: target.kind === "record" ? target.field : undefined, comment: comments?.start, at, openField: (fid, point) => setPanel({ target: { kind: "field", id: fid }, anchor: point }), askDeleteField, select: (rid) => rid && grid.focusRecord(rid) }) })
  }
  const close = () => setPending(null)

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-canvas text-fg">
      <Toolbar model={model} query={query} searching={searching} onQuery={setQuery} onSearching={setSearching} onNewRecord={newRecord} />
      {model.notice && <Banner tone="warning">{model.notice}</Banner>}
      {model.error && <ErrorStrip onDismiss={model.clearError}>{model.error}</ErrorStrip>}
      <Grid
        model={model}
        rows={rows}
        grid={grid}
        remote={remote}
        comments={comments}
        query={query.trim()}
        onClearSearch={() => setQuery("")}
        onNewRecord={newRecord}
        onMenu={openMenu}
        onField={(field, anchor) => !model.readOnly && setPanel({ target: { kind: "field", id: field.id }, anchor })}
        onAddField={(anchor) => setPanel({ target: { kind: "new" }, anchor })}
      />
      {panel && <FieldPanel target={panel.target} anchor={panel.anchor} model={model} onClose={() => setPanel(null)} onRetype={askRetype} onDelete={(f) => askDeleteField(f.id)} />}
      <ConfirmDialog
        isOpen={pending?.kind === "delete-field"}
        title={pending?.kind === "delete-field" ? m("deleteFieldTitle", { name: pending.field.name }) : ""}
        body={pending?.kind === "delete-field" ? m("deleteFieldBody", { n: pending.n }) : ""}
        action={m("deleteAction")}
        cancel={m("cancel")}
        onCancel={close}
        onConfirm={() => {
          if (pending?.kind === "delete-field") model.actions.removeField(pending.field.id)
          close()
        }}
      />
      <ConfirmDialog
        isOpen={pending?.kind === "retype"}
        title={pending?.kind === "retype" ? m("retypeTitle", { name: pending.field.name, type: typeName(pending.type) }) : ""}
        body={pending?.kind === "retype" ? m("retypeBody", { n: pending.dropped, total: pending.total }) : ""}
        action={m("retypeAction")}
        cancel={m("cancel")}
        onCancel={close}
        onConfirm={() => {
          if (pending?.kind === "retype") model.actions.retypeField(pending.field.id, pending.type)
          close()
        }}
      />
    </div>
  )
}
