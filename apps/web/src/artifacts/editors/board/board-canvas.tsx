// The board on screen: a host element for the two canvases, the tool row, the text overlay and the context-menu request. It wires a
// controller to the renderer and the input, and keeps React out of the render loop (React only sees the UI state).
import type { ArtifactMeta, SelectionContext } from "@zorel/client"
import { Banner } from "@zorel/ui"
import { useEffect, useRef, useState } from "react"
import type { Point } from "@zorel/board-core"
import type { EditorProps, LiveRoom } from "../../shell/types"
import { BoardToolbar } from "./board-toolbar"
import { CanvasRenderer } from "./canvas-renderer"
import { BoardController, type UiState } from "./controller"
import { attachInput } from "./input"
import { MENU_ACTIONS } from "./menu-actions"
import { m } from "./messages"
import { selectionContext } from "./selection-context"
import { TOOLS } from "./tools"
import { TextEdit } from "./text-edit"
import "./board.css"

const initial: UiState = { tool: "select", selection: [], canUndo: false, canRedo: false, zoom: 1, editing: null }

export function BoardCanvas({ artifact, room, readOnly, notice, onSelection, onMenu }: { artifact: ArtifactMeta; room: LiveRoom; readOnly: boolean; notice?: string; onSelection: (ctx: SelectionContext | null) => void; onMenu: EditorProps["onMenu"] }) {
  const host = useRef<HTMLDivElement>(null)
  const [controller, setController] = useState<BoardController | null>(null)
  const [ui, setUi] = useState<UiState>(initial)
  const [problem, setProblem] = useState<"imageRefused" | "imageFailed" | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const pickAt = useRef<Point | null>(null)
  const latest = useRef({ artifact, onSelection, onMenu })
  latest.current = { artifact, onSelection, onMenu }

  useEffect(() => {
    const el = host.current
    if (!el) return
    const renderer = new CanvasRenderer()
    renderer.mount(el)
    const c = new BoardController({
      room, readOnly, host: el, renderer, onUi: setUi, onNotice: setProblem,
      onPickImage: (at) => { pickAt.current = at; picker.current?.click() },
      onSelection: (ids, board) => latest.current.onSelection(selectionContext(latest.current.artifact, board, ids))
    })
    const detach = attachInput(el, c, {
      onMenu: (at, target, world) =>
        latest.current.onMenu({
          ...at, menu: target, target, label: m(target === "element" ? "menuElement" : "menuBackground"),
          onAction: (id) => MENU_ACTIONS[id]?.(c, world), onClose: () => host.current?.focus()
        })
    })
    const resized = new ResizeObserver(() => { renderer.refresh(); renderer.setViewport(c.viewport) })
    resized.observe(el)
    setController(c)
    c.sync()
    return () => { resized.disconnect(); detach(); c.destroy(); renderer.destroy(); setController(null); latest.current.onSelection(null) }
  }, [room, readOnly])

  useEffect(() => { if (host.current) host.current.style.cursor = TOOLS[ui.tool].cursor }, [ui.tool])

  return (
    <div className="brd">
      {readOnly && <Banner>{notice ?? m("viewOnly")}</Banner>}
      {problem && <Banner tone="warning" action={m("dismiss")} onAction={() => setProblem(null)}>{m(problem)}</Banner>}
      <div className="brd-stage">
        <div ref={host} className="brd-host" tabIndex={0} role="application" aria-label={m("canvas")} />
        {controller && <BoardToolbar ui={ui} controller={controller} readOnly={readOnly} onInsertImage={() => { pickAt.current = null; picker.current?.click() }} />}
        <input ref={picker} type="file" accept="image/*" multiple hidden aria-label={m("insertImage")} onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (controller && files.length) void controller.addImages(files, pickAt.current ?? undefined) }} />
        {controller && ui.editing && <TextEdit key={ui.editing.id} editing={ui.editing} zoom={ui.zoom} onDone={(text) => { controller.endEdit(text); host.current?.focus() }} />}
      </div>
    </div>
  )
}
