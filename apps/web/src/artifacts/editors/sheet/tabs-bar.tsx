// The tabs of the workbook along the bottom: switch, add, rename in place (double click or the menu), a menu on right-click.
import { Plus } from "lucide-react"
import { useRef, type KeyboardEvent } from "react"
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
  return (
    <input
      className="sheet-tab-input"
      autoFocus
      defaultValue={name}
      aria-label={m("tabName")}
      maxLength={100}
      onFocus={(e) => e.target.select()}
      onBlur={(e) => finish(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(e.currentTarget.value)
        else if (e.key === "Escape") finish(null)
      }}
      data-tab={id}
    />
  )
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
    <div className="sheet-tabs">
      <div role="tablist" aria-label={m("tabs")} className="sheet-tablist" onKeyDown={arrows}>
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
              className="sheet-tab"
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
        <button type="button" className="sheet-tab-add" aria-label={m("tabAdd")} title={m("tabAdd")} onClick={onAdd}>
          <Plus size={16} strokeWidth={1.6} aria-hidden />
        </button>
      )}
    </div>
  )
}
