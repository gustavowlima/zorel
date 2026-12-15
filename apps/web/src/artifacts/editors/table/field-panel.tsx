// The panel of a field, opened from its header (or from the "+" for a new one): name, type, the options of a select, sort,
// hide and delete. It is one floating card with pages (main, type, options, one option) so nothing nests another popup: a
// popup opened from a panel would count as a press outside it. Type changes and deletes are asked of the editor, which owns
// the confirm dialogs.
import { Button, FloatingPanel, type FloatingAnchor, IconButton, MenuList, MenuRow, MenuSeparator } from "@zorel/ui"
import { SortAsc, ArrowLeft, SortDesc, ChevronRight, EyeOff, Pencil, Plus, Trash, Close } from "@zorel/icons"
import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import type { Field } from "@zorel/table-core"
import { FIELD_TYPE_IDS, freshName } from "./edits"
import { iconOf, typeName } from "./field-types"
import { m } from "./messages"
import { OptionEdit } from "./option-edit"
import { PANEL, PICK_EDIT, PICK_MAIN, PICK_ROW, PanelActions, PanelBody, PanelError, PanelHead, PanelLabel, PanelTitle, PickSearch } from "./panel-parts"
import { Tag } from "./tag"
import type { TableModel } from "./use-table"

export type PanelTarget = { readonly kind: "new" } | { readonly kind: "field"; readonly id: string }
type Page = "main" | "type" | "options" | { readonly option: string }

interface Props {
  readonly target: PanelTarget
  readonly anchor: FloatingAnchor
  readonly model: TableModel
  onClose(): void
  onRetype(field: Field, type: string): void
  onDelete(field: Field): void
}

const Head = ({ title, onBack }: { title: string; onBack: () => void }) => (
  <PanelHead>
    <IconButton icon={ArrowLeft} label={m("back")} size="xs" onPress={onBack} />
    <PanelTitle>{title}</PanelTitle>
  </PanelHead>
)

function TypeList({ current, onPick }: { current: string | null; onPick: (type: string) => void }) {
  return (
    <MenuList label={m("fieldType")} role="listbox">
      {FIELD_TYPE_IDS.map((type) => (
        <MenuRow key={type} role="option" label={typeName(type)} icon={iconOf(type)} checked={type === current} onPress={() => onPick(type)} />
      ))}
    </MenuList>
  )
}

function NewField({ model, onClose }: Pick<Props, "model" | "onClose">) {
  const [name, setName] = useState(() => freshName(model.table, (n) => m("fieldDefault", { n })))
  const [type, setType] = useState("text")
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => void input.current?.select(), [])
  const create = () => {
    if (name.trim() && model.actions.addField(name.trim(), type)) onClose()
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter") return
    e.preventDefault()
    create()
  }
  return (
    <PanelBody onKeyDown={onKeyDown}>
      <PickSearch ref={input} aria-label={m("fieldName")} value={name} onChange={(e) => setName(e.target.value)} />
      <PanelLabel>{m("fieldType")}</PanelLabel>
      <TypeList current={type} onPick={setType} />
      <PanelActions>
        <Button variant="ghost" size="sm" onPress={onClose}>{m("cancel")}</Button>
        <Button variant="primary" size="sm" isDisabled={!name.trim()} onPress={create}>{m("create")}</Button>
      </PanelActions>
    </PanelBody>
  )
}

function OptionsPage({ field, model, onOpen }: { field: Field; model: TableModel; onOpen: (id: string) => void }) {
  const [label, setLabel] = useState("")
  const api = model.actions.optionsOf(field.id, null)
  const add = () => {
    if (label.trim() && api.create(label.trim())) setLabel("")
  }
  return (
    <PanelBody>
      <MenuList label={m("options")}>
        {(field.options ?? []).map((o) => (
          <li key={o.id} role="none" className={PICK_ROW}>
            <span className={PICK_MAIN}><Tag option={o} /></span>
            <button type="button" className={PICK_EDIT} aria-label={m("optionEdit", { label: o.label })} onClick={() => onOpen(o.id)}>
              <Pencil size={14} aria-hidden />
            </button>
          </li>
        ))}
      </MenuList>
      <div className="flex items-center gap-1.5">
        <PickSearch className="flex-1" aria-label={m("optionName")} placeholder={m("optionAdd")} value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())} />
        <IconButton icon={Plus} label={m("optionAdd")} size="sm" isDisabled={!label.trim()} onPress={add} />
      </div>
    </PanelBody>
  )
}

function Main({ field, model, onPage, onClose, onDelete }: { field: Field; model: TableModel; onPage: (p: Page) => void } & Pick<Props, "onClose" | "onDelete">) {
  const [name, setName] = useState(field.name)
  const [bad, setBad] = useState(false)
  const sorted = model.view.sort.find((s) => s.field === field.id)
  const rename = () => {
    const next = name.trim()
    if (!next || next === field.name) return setName(field.name)
    setBad(!model.actions.renameField(field.id, next))
  }
  const run = (fn: () => void) => () => {
    fn()
    onClose()
  }
  return (
    <PanelBody>
      <PickSearch
        aria-label={m("fieldName")}
        aria-invalid={bad || undefined}
        value={name}
        disabled={model.readOnly}
        onChange={(e) => { setName(e.target.value); setBad(false) }}
        onBlur={rename}
        onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), rename())}
      />
      <MenuList label={m("editField")}>
        <MenuRow label={`${m("fieldType")}: ${typeName(field.type)}`} icon={iconOf(field.type)} disabled={model.readOnly} onPress={() => onPage("type")} />
        {field.type === "select" && <MenuRow label={`${m("options")} (${field.options?.length ?? 0})`} icon={ChevronRight} disabled={model.readOnly} onPress={() => onPage("options")} />}
        <MenuSeparator />
        <MenuRow label={m("sortAsc")} icon={SortAsc} checked={sorted?.dir === "asc"} disabled={model.readOnly} onPress={run(() => model.actions.setSort([{ field: field.id, dir: "asc" }]))} />
        <MenuRow label={m("sortDesc")} icon={SortDesc} checked={sorted?.dir === "desc"} disabled={model.readOnly} onPress={run(() => model.actions.setSort([{ field: field.id, dir: "desc" }]))} />
        {sorted && <MenuRow label={m("sortClear")} icon={Close} disabled={model.readOnly} onPress={run(() => model.actions.setSort([]))} />}
        <MenuSeparator />
        <MenuRow label={m("hideField")} icon={EyeOff} disabled={model.readOnly} onPress={run(() => model.actions.setHidden(field.id, true))} />
        <MenuRow label={m("deleteField")} icon={Trash} tone="danger" disabled={model.readOnly} onPress={run(() => onDelete(field))} />
      </MenuList>
      {bad && <PanelError>{m("optionDuplicate")}</PanelError>}
    </PanelBody>
  )
}

export function FieldPanel({ target, anchor, model, onClose, onRetype, onDelete }: Props) {
  const [page, setPage] = useState<Page>("main")
  const field = target.kind === "field" ? model.table.fields.find((f) => f.id === target.id) : undefined
  if (target.kind === "field" && !field) return null // the field was deleted under the panel
  const back = () => setPage("main")
  const content = !field ? <NewField model={model} onClose={onClose} /> : page === "type" ? (
    <>
      <Head title={m("fieldType")} onBack={back} />
      <PanelBody><TypeList current={field.type} onPick={(type) => { onClose(); if (type !== field.type) onRetype(field, type) }} /></PanelBody>
    </>
  ) : page === "options" ? (
    <>
      <Head title={m("options")} onBack={back} />
      <OptionsPage field={field} model={model} onOpen={(id) => setPage({ option: id })} />
    </>
  ) : typeof page === "object" ? (
    <OptionEdit option={field.options?.find((o) => o.id === page.option) ?? { id: "", label: "", color: "gray" }} options={model.actions.optionsOf(field.id, null)} onBack={() => setPage("options")} />
  ) : (
    <Main field={field} model={model} onPage={setPage} onClose={onClose} onDelete={onDelete} />
  )
  return (
    <FloatingPanel anchor={anchor} placement="bottom-start" gap={4} onDismiss={onClose} restoreFocus className={PANEL} role="dialog" aria-label={field?.name ?? m("addField")}>
      {content}
    </FloatingPanel>
  )
}
