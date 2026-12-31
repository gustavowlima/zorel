// The sheet editor (spec 044 W6): fills the shell's body edge to edge. The formula bar, the grid with the floating dock over its bottom edge, and the tabs.
// All state lives in `useSheet`; this file only joins the parts and renders the context menu from the `menus` table.
import { CenterSpinner, usePhone } from "@zorel/ui"
import { ErrorStrip } from "../chrome"
import { useCallback, useRef, useState, type RefObject } from "react"
import { useCommentsHost } from "../../comments/use-comments"
import { useAskAgent } from "../../shared/use-ask-agent"
import type { EditorProps } from "../../shell/types"
import { ACTIONS, aim } from "./actions"
import { SheetDock } from "./dock/sheet-dock"
import { FindBar, useFindShortcut } from "../../shared/find/find-bar"
import { usePublishHistory } from "../../shared/history"
import { SheetDialogs } from "./dialogs"
import { hiddenAround } from "./axis"
import { FormulaBar } from "./formula-bar"
import { useSheetFind } from "./use-sheet-find"
import { Grid } from "./grid"
import { useSheetComments, type GridApi } from "./use-sheet-comments"
import { m } from "./messages"
import { usePublishSheetPresence, useRemote } from "./presence"
import { colName, A1, rectOf } from "./selection"
import { TabsBar } from "./tabs-bar"
import { useSheet, type Sheet, type Target } from "./use-sheet"
import "../../shared/palette.css"

/** `inline`: shown in place inside a document, which has its own dock: the cells, the formula bar and the menus, and tabs only when there are several. */
export function SheetEditor({ artifact, room, readOnly, onSelection, onMenu, onAsk, chatOpen, inline = false }: EditorProps & { readonly inline?: boolean }) {
  const { publish, ask } = useAskAgent({ onSelection, onAsk })
  const comments = useCommentsHost()
  const canComment = !!comments?.canComment && comments.canAnchor
  const host = useRef(comments)
  host.current = comments
  const startComment = useCallback(() => host.current?.startDraft(), [])
  const gridApi = useRef<GridApi | null>(null)
  const sheet = useSheet(room, readOnly, artifact, publish, canComment ? startComment : undefined)
  const marks = useSheetComments(sheet, comments, gridApi)
  usePublishSheetPresence(room, sheet)
  const remote = useRemote(room, sheet)
  if (!sheet) return <CenterSpinner label={m("loading")} />
  return <LoadedSheet sheet={sheet} remote={remote} marks={marks} gridApi={gridApi} comments={comments} readOnly={readOnly} chatOpen={!!chatOpen} inline={inline} onMenu={onMenu} ask={ask} />
}

/** Whether hidden rows or columns touch what a menu of a header works on. */
const hiddenAt = (sheet: Sheet, t: Target): boolean => {
  const { r1, r2, c1, c2 } = rectOf(aim(sheet, t))
  return t.kind === "row" ? hiddenAround(sheet.tab, "rows", r1, r2) !== null : t.kind === "column" && hiddenAround(sheet.tab, "cols", c1, c2) !== null
}

interface LoadedProps {
  readonly sheet: Sheet
  readonly remote: ReturnType<typeof useRemote>
  readonly marks: ReturnType<typeof useSheetComments>
  readonly gridApi: RefObject<GridApi | null>
  readonly comments: ReturnType<typeof useCommentsHost>
  readonly readOnly: boolean
  readonly chatOpen: boolean
  readonly inline: boolean
  readonly onMenu: EditorProps["onMenu"]
  readonly ask: (ctx: ReturnType<Sheet["context"]>) => void
}

/** The sheet once it is open: the formula bar, the grid with its dock, the tabs and the find bar (Mod+F inside the editor). */
function LoadedSheet({ sheet, remote, marks, gridApi, comments, readOnly, chatOpen, inline, onMenu, ask }: LoadedProps) {
  const find = useSheetFind(sheet, gridApi)
  const [root, setRoot] = useState<HTMLElement | null>(null)
  useFindShortcut(root, find.show)
  const phone = usePhone()
  const { model } = sheet
  const history = readOnly || inline ? null : { canUndo: model.canUndo(), canRedo: model.canRedo(), undo: model.undo, redo: model.redo }
  usePublishHistory(history)
  const latest = useRef(sheet) // a menu acts on the selection there is when a row is chosen: opening it may have just changed it
  latest.current = sheet
  const nameOf = (t: Target) => (t.kind === "column" ? colName(t.c) : t.kind === "row" ? String(t.r + 1) : t.kind === "tab" ? (sheet.model.wb.tabs[t.id]?.name ?? "") : A1(t.at ?? sheet.sel.focus)) + (sheet.canComment ? "+comment" : "") + (hiddenAt(sheet, t) ? "+hidden" : "") + (sheet.tab.freeze ? "+frozen" : "")
  const open = (at: { x: number; y: number }, target: Target) =>
    onMenu({ ...at, menu: target.kind, target: nameOf(target), label: m("grid"), onAction: (id) => void ACTIONS[id]?.(latest.current, target) })
  return (
    <div className="relative flex h-full min-h-0 flex-col bg-canvas text-fg" ref={setRoot}>
      <FormulaBar sheet={sheet} />
      {sheet.error && <ErrorStrip onDismiss={sheet.clearError}>{sheet.error}</ErrorStrip>}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {find.open && (
          <FindBar query={find.query} onQuery={find.setQuery} matchCase={find.matchCase} onMatchCase={find.setMatchCase} total={find.total} at={find.at} onStep={find.step} onClose={find.close} replace={readOnly ? undefined : { onOne: find.replaceOne, onAll: find.replaceEvery }} />
        )}
        <Grid sheet={sheet} remote={remote} onMenu={open} marks={marks} onMark={(id) => comments?.openThread(id)} api={gridApi} finds={find.finds} />
        {!inline && !readOnly && (
          // A strip of its own: floating over the grid, the dock hid the last rows on screen.
          <div className="relative h-14 flex-none border-t border-border [&>.fdock-slot]:bottom-2"><SheetDock sheet={sheet} history={phone ? history : null} chatOpen={chatOpen} onAsk={() => ask(sheet.context())} /></div>
        )}
      </div>
      {(!inline || sheet.model.wb.tabOrder.length > 1) && <TabsBar sheet={sheet} onMenu={open} onAdd={() => void ACTIONS["tab-add"]?.(sheet, { kind: "cell" })} />}
      <SheetDialogs sheet={sheet} key={sheet.dialog?.kind} />
    </div>
  )
}
