// The board on screen: a host element for the two canvases, the tool row, the text overlay and the context-menu request. It wires a
// controller to the renderer and the input, and keeps React out of the render loop (React only sees the UI state).
import type { ArtifactMeta, SelectionContext } from "@zorel/client"
import { Banner, FloatingPanel, usePhone } from "@zorel/ui"
import { useEffect, useMemo, useRef, useState } from "react"
import type { Point } from "@zorel/board-core"
import type { EditorProps, LiveRoom } from "../../shell/types"
import { BoardToolbar, BoardZoom } from "./board-toolbar"
import { BoardMinimap } from "./minimap"
import { PinPreview } from "./pin-preview"
import { FindBar, useFindShortcut } from "../../shared/find/find-bar"
import { findAll, stepIndex } from "../../shared/find/match"
import { useWho } from "../../shell/use-who"
import { CanvasRenderer } from "./canvas-renderer"
import { useCommentsHost } from "../../comments/use-comments"
import { registerLiveBoard } from "../../shared/live-boards"
import type { ConnectorDrop } from "./connector-drag"
import { keepFocus, SHAPES_PANEL, ShapeGrid } from "./controls/shape-grid"
import { boardHandle } from "./comment-anchor-ui"
import { BoardController, type Tool, type UiState } from "./controller"
import { EmbedPicker } from "../../shared/embed"
import { SelectionControls } from "./selection-bar/selection-bar"
import { loadPrefs } from "./tool-options/prefs"
import { TOOL_CONTROLS, ToolOptionsFor } from "./tool-options/tool-options"
import { attachInput } from "./input"
import { MENU_ACTIONS } from "./menu-actions"
import { usePublishHistory } from "../../shared/history"
import { menuTraits } from "./menus"
import { m } from "./messages"
import { selectionContext } from "./selection-context"
import { TOOLS } from "./tools"
import { TextEdit } from "./text-edit"
import "./board.css"

const NO_THREADS: readonly never[] = []
const initial: UiState = { tool: "select", selection: [], canUndo: false, canRedo: false, zoom: 1, editing: null, count: 0, box: null, interacting: false, prefs: loadPrefs() }

export function BoardCanvas({ artifact, room, readOnly, notice, onSelection, onMenu, chatOpen, onAsk, target }: { target?: string | undefined; artifact: ArtifactMeta; room: LiveRoom; readOnly: boolean; notice?: string; onSelection: (ctx: SelectionContext | null) => void; onMenu: EditorProps["onMenu"]; chatOpen: boolean; onAsk: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const [controller, setController] = useState<BoardController | null>(null)
  const [showMap, setShowMap] = useState(true)
  const [ui, setUi] = useState<UiState>(initial)
  const phone = usePhone()
  const history = controller && !readOnly ? { canUndo: ui.canUndo, canRedo: ui.canRedo, undo: () => controller.undo(), redo: () => controller.redo() } : null
  usePublishHistory(history)
  const [problem, setProblem] = useState<"imageRefused" | "imageFailed" | null>(null)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [embedPicking, setEmbedPicking] = useState(false)
  const embedAt = useRef<Point | null>(null)
  const [drop, setDrop] = useState<{ drop: ConnectorDrop; at: Point } | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const pickAt = useRef<Point | null>(null)
  const latest = useRef({ artifact, onSelection, onMenu })
  latest.current = { artifact, onSelection, onMenu }
  // Comments: the host (the shell's provider) holds the threads and the panel; the board only draws pins and says where a click landed.
  const comments = useCommentsHost()
  const host$ = useRef(comments)
  host$.current = comments
  const canComment = !!comments?.canComment && comments.canAnchor
  const who = useWho()
  // Find in the board: the elements whose text holds the query, in reading order; a step selects one and brings it to the middle.
  const [hostEl, setHostEl] = useState<HTMLDivElement | null>(null)
  const [find, setFind] = useState({ open: false, query: "", matchCase: false, at: 0 })
  useEffect(() => setHostEl(host.current), [])
  useFindShortcut(hostEl, () => setFind((f) => ({ ...f, open: true })))
  // The pin under the pointer, with the pointer's place on the screen: its thread is previewed beside it.
  const [hoverPin, setHoverPin] = useState<{ id: string; at: { x: number; y: number } } | null>(null)

  useEffect(() => {
    const el = host.current
    if (!el) return
    const renderer = new CanvasRenderer()
    renderer.mount(el)
    const c = new BoardController({
      room, readOnly, host: el, renderer, onUi: setUi, onNotice: setProblem,
      onPickImage: (at) => { pickAt.current = at; picker.current?.click() },
      onConnectorDrop: (d) => { const r = el.getBoundingClientRect(); setDrop({ drop: d, at: { x: r.left + d.screen.x, y: r.top + d.screen.y } }) },
      onPickEmbed: (at) => { embedAt.current = at; setEmbedPicking(true) },
      canComment,
      onPlacePin: (anchor) => host$.current?.startDraft(anchor),
      onOpenPin: (id) => host$.current?.openThread(id),
      onMovePin: (id, anchor) => host$.current?.movePin(id, anchor),
      canMovePin: (id) => host$.current?.canMove(id) ?? false,
      onDeletePin: (id) => host$.current?.askDelete(id),
      onOrphans: (gone) => host$.current?.orphans(gone),
      artifactId: latest.current.artifact.id,
      itemLink: (id) => `${location.origin}${location.pathname}#/artifacts/${latest.current.artifact.id}?item=${id}`,
      onSelection: (ids, board) => latest.current.onSelection(selectionContext(latest.current.artifact, board, ids))
    })
    const PIN_ACTIONS: Readonly<Record<string, (id: string) => void>> = {
      "pin-open": (id) => c.openPin(id),
      "pin-resolve": (id) => void host$.current?.store.resolve(id).catch(() => {}), // the store already took it back
      "pin-reopen": (id) => void host$.current?.store.reopen(id).catch(() => {}),
      "pin-delete": (id) => host$.current?.askDelete(id)
    }
    const detach = attachInput(el, c, {
      onPinMenu: (at, id) => {
        const thread = host$.current?.snapshot.all.find((x) => x.id === id)
        if (!thread) return
        const may = [thread.status === "resolved" && "resolved", host$.current?.canResolve(thread) && "resolve", host$.current?.canDelete(thread) && "delete"].filter(Boolean)
        latest.current.onMenu({ ...at, menu: "pin", target: ["pin", ...may].join("+"), label: m("menuPin"), onAction: (action) => PIN_ACTIONS[action]?.(id), onClose: () => host.current?.focus() })
      },
      onMenu: (at, target, world) =>
        latest.current.onMenu({
          ...at, menu: target, target: [target, ...menuTraits(c, target)].join("+"), label: m(target === "element" ? "menuElement" : "menuBackground"),
          onAction: (id) => MENU_ACTIONS[id]?.(c, world), onClose: () => host.current?.focus()
        })
    })
    const resized = new ResizeObserver(() => { renderer.refresh(); renderer.setViewport(c.viewport) })
    resized.observe(el)
    setController(c)
    c.sync()
    const unregister = registerLiveBoard(latest.current.artifact.id, () => c.board, () => c.selection)
    host$.current?.register(boardHandle(c, () => el.focus()))
    return () => { host$.current?.register(null); unregister(); resized.disconnect(); detach(); c.destroy(); renderer.destroy(); setController(null); latest.current.onSelection(null) }
  }, [room, readOnly, canComment])

  useEffect(() => {
    const el = host.current
    if (!el || !controller) return
    const move = (e: PointerEvent) => {
      if (e.buttons) return setHoverPin(null)
      const r = el.getBoundingClientRect()
      const pin = controller.pinAt(controller.world({ x: e.clientX - r.left, y: e.clientY - r.top }))
      setHoverPin((was) => (pin ? (was?.id === pin.id ? was : { id: pin.id, at: { x: e.clientX, y: e.clientY } }) : was ? null : was))
    }
    const clear = () => setHoverPin(null)
    el.addEventListener("pointermove", move)
    el.addEventListener("pointerleave", clear)
    el.addEventListener("pointerdown", clear)
    return () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerleave", clear); el.removeEventListener("pointerdown", clear) }
  }, [controller])
  const hovered = hoverPin ? comments?.snapshot.all.find((t) => t.id === hoverPin.id) : undefined

  const found = useMemo(() => {
    if (!controller || !find.open || find.query === "") return []
    return controller.shown.elements
      .filter((el) => el.text && findAll(el.text, find.query, { matchCase: find.matchCase }, 1).length > 0)
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((el) => el.id)
  // eslint-disable-next-line -- `ui.count` ticks when the board changes
  }, [controller, find.open, find.query, find.matchCase, ui.count])
  const reveal = (at: number) => { const id = found[at]; if (id) controller?.reveal(id) }
  const change = (next: Partial<typeof find>) => { setFind((f) => ({ ...f, ...next })); if ("query" in next || "matchCase" in next) setTimeout(() => reveal(0)) }

  // The pins follow the panel: the threads (the filter decides whether resolved ones show), the open thread, and the comment being written.
  const snapshot = comments?.snapshot
  const showResolved = snapshot?.filter !== "open"
  const active = comments?.active ?? null
  useEffect(() => { controller?.setComments(comments?.frozen ? NO_THREADS : (snapshot?.all ?? NO_THREADS), showResolved, active) }, [controller, snapshot?.all, showResolved, active, comments?.frozen])
  const draft = comments?.draft
  useEffect(() => { controller?.setPending(draft?.kind === "board" ? draft : null) }, [controller, draft])

  // A deep link names an item or a frame: select it and bring it into view (waits for the board when it is still loading).
  useEffect(() => { if (controller && target) controller.focusOn(target) }, [controller, target])
  useEffect(() => { if (host.current) host.current.style.cursor = TOOLS[ui.tool].cursor }, [ui.tool])
  // The options bar opens when a tool with options is picked and closes when the person starts working on the board (a press on it).
  useEffect(() => { setOptionsOpen(!!TOOL_CONTROLS[ui.tool]) }, [ui.tool])
  useEffect(() => {
    const el = host.current
    if (!el) return
    const close = () => setOptionsOpen(false)
    el.addEventListener("pointerdown", close)
    return () => el.removeEventListener("pointerdown", close)
  }, [controller])

  return (
    <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col">
      {readOnly && <Banner>{notice ?? m("viewOnly")}</Banner>}
      {problem && <Banner tone="warning" action={m("dismiss")} onAction={() => setProblem(null)}>{m(problem)}</Banner>}
      <div className="brd-stage @container relative min-h-0 flex-1 overflow-hidden">
        <div
          ref={host}
          className="brd-host absolute inset-0 touch-none bg-canvas outline-none select-none"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the canvas is a role="application" surface that owns its own keyboard handling, so it must take focus.
          tabIndex={0}
          role="application"
          aria-label={m("canvas")}
        />
        {controller && <BoardToolbar history={phone ? history : null} onTool={(tool: Tool) => { if (ui.editing) (document.activeElement as HTMLElement | null)?.blur() /* the dock keeps focus in the field: end the edit first */; controller.setTool(tool); setOptionsOpen(!!TOOL_CONTROLS[tool]) }} chatOpen={chatOpen} onAsk={onAsk} ui={ui} controller={controller} readOnly={readOnly} onInsertImage={() => { pickAt.current = null; picker.current?.click() }} onInsertEmbed={() => { embedAt.current = null; setEmbedPicking(true) }} />}
        {controller && optionsOpen && <ToolOptionsFor controller={controller} ui={ui} />}
        {controller && <SelectionControls controller={controller} ui={ui} />}
        {controller && <BoardZoom showMap={showMap} onToggleMap={() => setShowMap((shown) => !shown)} ui={ui} controller={controller} />}
        {find.open && (
          <FindBar
            query={find.query}
            onQuery={(query) => change({ query, at: 0 })}
            matchCase={find.matchCase}
            onMatchCase={(matchCase) => change({ matchCase, at: 0 })}
            total={found.length}
            at={Math.min(find.at, Math.max(found.length - 1, 0))}
            onStep={(by) => { const at = stepIndex(find.at, found.length, by); setFind((f) => ({ ...f, at })); reveal(at) }}
            onClose={() => { setFind((f) => ({ ...f, open: false })); host.current?.focus() }}
          />
        )}
        {controller && showMap && <BoardMinimap ui={ui} controller={controller} />}
        {hoverPin && hovered && <PinPreview thread={hovered} number={1 + (comments?.snapshot.all.filter((t) => t.createdAt < hovered.createdAt).length ?? 0)} at={hoverPin.at} find={who.find} />}
        <input ref={picker} type="file" accept="image/*" multiple hidden aria-label={m("insertImage")} onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (controller && files.length) void controller.addImages(files, pickAt.current ?? undefined) }} />
        {controller && embedPicking && <EmbedPicker isOpen exclude={artifact.id} onClose={() => setEmbedPicking(false)} onPick={(ref) => { setEmbedPicking(false); controller.addEmbed(ref, embedAt.current ?? undefined) }} />}
        {controller && drop && (
          <FloatingPanel anchor={drop.at} placement="bottom-start" gap={8} onDismiss={() => setDrop(null)} className={SHAPES_PANEL} role="dialog" aria-label={m("shapes")} onMouseDown={keepFocus}>
            <ShapeGrid onPick={(kind) => { controller.completeDrop(drop.drop, kind); setDrop(null); host.current?.focus() }} />
          </FloatingPanel>
        )}
        {controller && ui.editing && <TextEdit key={ui.editing.id} editing={ui.editing} zoom={ui.zoom} onDone={(text) => { controller.endEdit(text); host.current?.focus() }} />}
      </div>
    </div>
  )
}
