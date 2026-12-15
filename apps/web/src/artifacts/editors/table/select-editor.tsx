// The editor of a select cell: a panel under the cell with a search box, the options as tags and, when the text matches none,
// "Create “text”". Enter picks the highlighted row, arrows move it, Escape closes. The pencil of a row edits that option
// (rename, colour, delete); the same OptionEdit serves the field panel.
import { MenuList, FloatingPanel, cx } from "@zorel/ui"
import { Pencil, Plus } from "@zorel/icons"
import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import type { CellEditorProps } from "./cells"
import { m } from "./messages"
import { OptionEdit } from "./option-edit"
import { PANEL, PICK_EDIT, PICK_MAIN, PICK_ROW, PanelBody, PanelNote, PickSearch } from "./panel-parts"
import { pickRows, stepRow } from "./options"
import { Tag } from "./tag"

export function SelectEditor({ field, value, seed, options, onCommit, onCancel }: CellEditorProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [query, setQuery] = useState(seed ?? "")
  const [active, setActive] = useState(() => Math.max(0, (field.options ?? []).findIndex((o) => o.id === value)))
  const [editing, setEditing] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = field.options ?? []
  const rows = pickRows(list, query)
  const current = list.find((o) => o.id === value)
  const first = useRef(true)
  // biome-ignore lint/correctness/useExhaustiveDependencies: query is the trigger (a new search resets the highlight); the body does not read it
  useEffect(() => {
    if (first.current) first.current = false
    else setActive(0)
  }, [query])
  // biome-ignore lint/correctness/useExhaustiveDependencies: anchor and editing are the triggers (the panel or the option form just appeared); the body only focuses the input ref
  useEffect(() => {
    input.current?.focus({ preventScroll: true })
  }, [anchor, editing])

  const choose = (index: number) => {
    const row = rows[index]
    if (!row) return
    if (row.kind === "option") return onCommit(row.option.id)
    // Create and pick in one edit: one undo step takes both back.
    if (options.create(row.label, true)) onCancel()
  }
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation()
    if (e.key === "Escape") onCancel()
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      setActive(stepRow(active, e.key, rows.length))
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault()
      choose(active)
    }
  }
  const editedOption = list.find((o) => o.id === editing)

  return (
    <>
      <span ref={(node) => setAnchor(node?.closest<HTMLElement>("[role=gridcell]") ?? null)} className="inline-flex min-h-5.5 items-center">
        {current && <Tag option={current} />}
      </span>
      {anchor && (
        <FloatingPanel anchor={anchor} placement="bottom-start" gap={4} onDismiss={onCancel} className={PANEL} role="dialog" aria-label={field.name}>
          {editedOption ? (
            <OptionEdit option={editedOption} options={options} onBack={() => setEditing(null)} />
          ) : (
            <PanelBody onKeyDown={onKeyDown}>
              <PickSearch ref={input} role="combobox" aria-expanded aria-controls="tbl-pick-list" aria-label={m("optionSearch")} placeholder={m("optionSearch")} value={query} onChange={(e) => setQuery(e.target.value)} />
              {rows.length === 0 ? (
                <PanelNote>{m("optionNone")}</PanelNote>
              ) : (
                <MenuList label={field.name} role="listbox">
                  {rows.map((row, i) =>
                    row.kind === "option" ? (
                      // biome-ignore lint/a11y/useFocusableInteractive: listbox pattern; the search input keeps focus and arrows move the highlighted row, so options are not tab stops
                      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: an <li> of the shared MenuList acts as a listbox option; a native <option> cannot hold the edit button
                      <li key={row.option.id} role="option" aria-selected={row.option.id === value} className={PICK_ROW} data-active={i === active || undefined} onPointerMove={() => setActive(i)}>
                        <button type="button" className={PICK_MAIN} onClick={() => choose(i)}>
                          <Tag option={row.option} />
                        </button>
                        <button type="button" className={PICK_EDIT} aria-label={m("optionEdit", { label: row.option.label })} onClick={() => setEditing(row.option.id)}>
                          <Pencil size={14} aria-hidden />
                        </button>
                      </li>
                    ) : (
                      // biome-ignore lint/a11y/useFocusableInteractive: listbox pattern; the search input keeps focus and arrows move the highlighted row, so options are not tab stops
                      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: an <li> of the shared MenuList acts as a listbox option; a native <option> cannot hold the edit button
                      <li key="create" role="option" aria-selected={false} className={PICK_ROW} data-active={i === active || undefined} onPointerMove={() => setActive(i)}>
                        <button type="button" className={cx(PICK_MAIN, "text-fg-secondary")} onClick={() => choose(i)}>
                          <Plus size={14} aria-hidden />
                          {m("optionCreate", { label: row.label })}
                        </button>
                      </li>
                    )
                  )}
                </MenuList>
              )}
            </PanelBody>
          )}
        </FloatingPanel>
      )}
    </>
  )
}
