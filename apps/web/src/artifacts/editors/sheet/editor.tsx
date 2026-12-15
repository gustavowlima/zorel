// The sheet editor (spec 044 W6): fills the shell's body edge to edge. The formula bar, the grid with the floating dock over its bottom edge, and the tabs.
// All state lives in `useSheet`; this file only joins the parts and renders the context menu from the `menus` table.
import { CenterSpinner } from "@zorel/ui"
import { ErrorStrip } from "../chrome"
import { useCallback, useRef, useState, type RefObject } from "react"
import { useCommentsHost } from "../../comments/use-comments"
import { useAskAgent } from "../../shared/use-ask-agent"
import type { EditorProps } from "../../shell/types"
import { ACTIONS } from "./actions"
import { SheetDock } from "./dock/sheet-dock"
import { FindPlace } from "../../shared/find/find-slot"
import { FindBar, FindOnlyDock, useFindShortcut } from "../../shared/find/find-bar"
import { FormulaBar } from "./formula-bar"
import { useSheetFind } from "./use-sheet-find"
import { Grid } from "./grid"
import { useSheetComments, type GridApi } from "./use-sheet-comments"
import { m } from "./messages"
import { usePublishSheetPresence, useRemote } from "./presence"
import { colName, A1 } from "./selection"
import { TabsBar } from "./tabs-bar"
import { useSheet, type Sheet, type Target } from "./use-sheet"
import "../../shared/palette.css"

export function SheetEditor({ artifact, room, readOnly, onSelection, onMenu, onAsk, chatOpen }: EditorProps) {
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
  return <LoadedSheet sheet={sheet} remote={remote} marks={marks} gridApi={gridApi} comments={comments} readOnly={readOnly} chatOpen={!!chatOpen} onMenu={onMenu} ask={ask} />
}

interface LoadedProps {
  readonly sheet: Sheet
  readonly remote: ReturnType<typeof useRemote>
  readonly marks: ReturnType<typeof useSheetComments>
  readonly gridApi: RefObject<GridApi | null>
  readonly comments: ReturnType<typeof useCommentsHost>
  readonly readOnly: boolean
  readonly chatOpen: boolean
  readonly onMenu: EditorProps["onMenu"]
  readonly ask: (ctx: ReturnType<Sheet["context"]>) => void
}

/** The sheet once it is open: the formula bar, the grid with its dock, the tabs and the find bar (Mod+F inside the editor). */
function LoadedSheet({ sheet, remote, marks, gridApi, comments, readOnly, chatOpen, onMenu, ask }: LoadedProps) {
  const find = useSheetFind(sheet, gridApi)
  const [root, setRoot] = useState<HTMLElement | null>(null)
  useFindShortcut(root, find.show)
  const nameOf = (t: Target) => (t.kind === "column" ? colName(t.c) : t.kind === "row" ? String(t.r + 1) : t.kind === "tab" ? (sheet.model.wb.tabs[t.id]?.name ?? "") : A1(sheet.sel.focus)) + (sheet.canComment ? "+comment" : "")
  const open = (at: { x: number; y: number }, target: Target) =>
    onMenu({ ...at, menu: target.kind, target: nameOf(target), label: m("grid"), onAction: (id) => void ACTIONS[id]?.(sheet, target) })
  // A blank tab: no cell holds a value or a formula (a style alone does not count).
  const blank = Object.values(sheet.tab.cells).every((cell) => cell.f === undefined && (cell.v === undefined || cell.v === null || cell.v === ""))
  return (
    <div className="relative flex h-full min-h-0 flex-col bg-canvas text-fg" ref={setRoot}>
      <FormulaBar sheet={sheet} />
      {sheet.error && <ErrorStrip onDismiss={sheet.clearError}>{sheet.error}</ErrorStrip>}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {find.open && (
          <FindPlace>
            <FindBar query={find.query} onQuery={find.setQuery} matchCase={find.matchCase} onMatchCase={find.setMatchCase} total={find.total} at={find.at} onStep={find.step} onClose={find.close} replace={readOnly ? undefined : { onOne: find.replaceOne, onAll: find.replaceEvery }} />
          </FindPlace>
        )}
        <Grid sheet={sheet} remote={remote} onMenu={open} marks={marks} onMark={(id) => comments?.openThread(id)} api={gridApi} finds={find.finds} />
        {blank && <p data-part="empty-hint" className="pointer-events-none absolute inset-x-0 top-16 z-1 m-0 px-4 text-center text-small text-fg-dim">{m("emptySheet")}</p>}
        {readOnly ? <FindOnlyDock onPress={find.show} /> : <SheetDock sheet={sheet} chatOpen={chatOpen} onAsk={() => ask(sheet.context())} onFind={find.show} />}
      </div>
      <TabsBar sheet={sheet} onMenu={open} onAdd={() => void ACTIONS["tab-add"]?.(sheet, { kind: "cell" })} />
    </div>
  )
}
