// The sheet editor (spec 044 W6): fills the shell's body edge to edge. A toolbar, the formula bar, the grid and the tabs.
// All state lives in `useSheet`; this file only joins the parts and renders the context menu from the `menus` table.
import { Skeleton } from "@zorel/ui"
import type { EditorProps } from "../../shell/types"
import { ACTIONS } from "./actions"
import { FormulaBar } from "./formula-bar"
import { Grid } from "./grid"
import { m } from "./messages"
import { usePublishPresence, useRemote } from "./presence"
import { colName, A1 } from "./selection"
import { SheetToolbar } from "./sheet-toolbar"
import { TabsBar } from "./tabs-bar"
import { useSheet, type Target } from "./use-sheet"
import "./sheet.css"

export function SheetEditor({ artifact, room, readOnly, onSelection, onMenu }: EditorProps) {
  const sheet = useSheet(room, readOnly, artifact, onSelection)
  usePublishPresence(room, sheet)
  const remote = useRemote(room, sheet)
  if (!sheet) return <Skeleton label={m("loading")} rows={6} className="sheet-loading" />

  const nameOf = (t: Target) => (t.kind === "column" ? colName(t.c) : t.kind === "row" ? String(t.r + 1) : t.kind === "tab" ? (sheet.model.wb.tabs[t.id]?.name ?? "") : A1(sheet.sel.focus))
  const open = (at: { x: number; y: number }, target: Target) =>
    onMenu({ ...at, menu: target.kind, target: nameOf(target), label: m("grid"), onAction: (id) => void ACTIONS[id]?.(sheet, target) })
  return (
    <div className="sheet-editor-root">
      <SheetToolbar sheet={sheet} />
      <FormulaBar sheet={sheet} />
      {sheet.error && (
        <div className="sheet-error" role="alert" onClick={sheet.clearError}>
          {sheet.error}
        </div>
      )}
      <Grid sheet={sheet} remote={remote} onMenu={open} />
      <TabsBar sheet={sheet} onMenu={open} onAdd={() => void ACTIONS["tab-add"]?.(sheet, { kind: "cell" })} />
    </div>
  )
}
