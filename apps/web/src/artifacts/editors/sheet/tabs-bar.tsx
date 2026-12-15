// The tabs of the workbook along the bottom: switch, add, rename in place (double click or the menu), a menu on right-click.
import { FilterChip, InlineInput, ToolButton, cx } from "@zorel/ui"
import { Filter, Plus } from "@zorel/icons"
import { useRef, type KeyboardEvent } from "react"
import { CORNER } from "../chrome"
import { m } from "./messages"
import type { Sheet, Target } from "./use-sheet"

function RenameField({ sheet, id, name }: { sheet: Sheet; id: string; name: string }) {
  const done = useRef(false)
  const finish = (text: string | null) => {
    if (done.current) return
    done.current = true
    const next = text?.trim()
    if (next && next !== name) sheet.structure([{ op: "rename_tab", tab: name, name: next }])
    sheet.rename(null)
  }
  return <InlineInput className="h-(--control-h-sm) w-35 rounded-item bg-field px-2.5 text-small text-fg shadow-[inset_0_0_0_1px_var(--color-accent-line)] outline-none" label={m("tabName")} value={name} maxLength={100} data-tab={id} onCommit={finish} onCancel={() => finish(null)} />
}

export function TabsBar({ sheet, onMenu, onAdd }: { sheet: Sheet; onMenu: (at: { x: number; y: number }, target: Target) => void; onAdd: () => void }) {
  const { model, tab, renaming, readOnly } = sheet
  const order = model.wb.tabOrder
  const arrows = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = order[(order.indexOf(tab.id) + step + order.length) % order.length]!
    sheet.selectTab(next)
    requestAnimationFrame(() => (e.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus())
  }
  return (
    <div className="flex items-center gap-1 border-t border-border bg-surface p-2">
      <div role="tablist" aria-label={m("tabs")} className="flex min-w-0 items-center gap-1 overflow-x-auto" onKeyDown={arrows}>
        {order.map((id) => {
          const t = model.wb.tabs[id]!
          return renaming === id ? (
            <RenameField key={id} sheet={sheet} id={id} name={t.name} />
          ) : (
            <button
              key={id}
              type="button"
              role="tab"
              data-tab={id}
              aria-selected={id === tab.id}
              tabIndex={id === tab.id ? 0 : -1}
              className={cx("h-(--control-h-sm) cursor-default bg-transparent px-3 text-small whitespace-nowrap text-fg-muted outline-none hover:bg-hover aria-selected:bg-accent-soft aria-selected:text-accent-text", CORNER)}
              onClick={() => sheet.selectTab(id)}
              onDoubleClick={() => !readOnly && sheet.rename(id)}
              onContextMenu={(e) => {
                e.preventDefault()
                onMenu({ x: e.clientX, y: e.clientY }, { kind: "tab", id })
              }}
            >
              {t.name}
            </button>
          )
        })}
      </div>
      {!readOnly && (
        <ToolButton icon={Plus} label={m("tabAdd")} onPress={onAdd} />
      )}
      {sheet.view.filters > 0 && <FilterChip className="ml-auto flex-none" icon={Filter} label={m("clearAllFilters")} count={sheet.view.filters} selected onPress={sheet.view.clearFilters} />}
    </div>
  )
}
