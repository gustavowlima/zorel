// Pointer, wheel and keyboard on the board's host element, apart from rendering (spec 044 Appendix A). Pointer events
// are applied at most once per animation frame (a burst of moves is coalesced), a drag is one session, and the
// keyboard maps through a table. This file turns browser events into controller calls and nothing else.
import type { Point } from "@zorel/board-core"
import type { BoardController, Tool } from "./controller"
import { grabKey } from "./connector-handles"
import { hoverCursor } from "./handle-cursors"
import { MENU_ACTIONS } from "./menu-actions"
import { commentTarget, panSession, type Session, TOOLS } from "./tools"

export interface InputOptions { onMenu(at: { x: number; y: number }, target: "element" | "background", world: Point): void; /** The menu of a comment's pin: pins sit above everything. */ onPinMenu(at: { x: number; y: number }, threadId: string): void }

const WHEEL_CAP = 25

const TOOL_KEYS: Readonly<Record<string, Tool>> = { v: "select", h: "hand", n: "note", t: "text", f: "frame", a: "arrow", p: "freehand", c: "comment" }
/** A bare letter: a tool, or (R, O, D) a shape kind in the shape tool (its options bar then shows it). */
const LETTERS: Readonly<Record<string, (c: BoardController) => void>> = {
  ...Object.fromEntries(Object.entries(TOOL_KEYS).map(([k, tool]) => [k, (c: BoardController) => c.setTool(tool)])),
  r: (c) => c.chooseShape("rect"), o: (c) => c.chooseShape("ellipse"), d: (c) => c.chooseShape("diamond")
}

/** What the pointer rests on, per tool, to outline softly (the overlay's hover outline): the select tool a frame's title, the comment tool whatever a click would comment on. */
const HOVER: Readonly<Partial<Record<Tool, (c: BoardController, p: Point) => string | null>>> = {
  select: (c, p) => (c.hit(p) ? null : c.tabAt(p)),
  comment: (c, p) => (c.pinAt(p) ? null : commentTarget(c, p)?.id ?? null)
}

/** Typing in a field (the text editor, a bar input) is not the board's. */
const typing = (e: Event): boolean => e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement

// Key chord -> action. `mod` is Cmd on macOS and Ctrl elsewhere. Arrow keys nudge by 1 (shift: 10) board units.
const CHORDS: Readonly<Record<string, (c: BoardController) => void>> = {
  "mod+z": (c) => c.undo(),
  "mod+shift+z": (c) => c.redo(),
  "mod+y": (c) => c.redo(),
  "mod+d": (c) => c.duplicateSelection(),
  "mod+b": (c) => c.toggleBold(),
  "mod+a": (c) => c.selectAll(),
  "mod+0": (c) => c.fitAll(),
  "mod+=": (c) => c.zoomBy(1.25),
  "mod+-": (c) => c.zoomBy(0.8),
  "mod+]": (c) => c.restackSelection("forward"),
  "mod+[": (c) => c.restackSelection("backward"),
  "]": (c) => c.restackSelection("front"),
  "[": (c) => c.restackSelection("back"),
  "mod+shift+l": (c) => c.lockSelection(c.selectedElements().every((e) => e.locked) ? undefined : "all"),
  "mod+shift+r": (c) => void MENU_ACTIONS["paste-replace"]?.(c, { x: 0, y: 0 }),
  "mod+shift+c": (c) => void c.copyPng(),
  delete: (c) => c.removeChosen(),
  backspace: (c) => c.removeChosen(),
  enter: (c) => c.editSelection(),
  escape: (c) => { c.select([]); c.setTool("select") },
  arrowleft: (c) => c.nudge(-1, 0), arrowright: (c) => c.nudge(1, 0), arrowup: (c) => c.nudge(0, -1), arrowdown: (c) => c.nudge(0, 1),
  "shift+arrowleft": (c) => c.nudge(-10, 0), "shift+arrowright": (c) => c.nudge(10, 0), "shift+arrowup": (c) => c.nudge(0, -10), "shift+arrowdown": (c) => c.nudge(0, 10)
}

export const chordOf = (e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">): string =>
  `${e.metaKey || e.ctrlKey ? "mod+" : ""}${e.shiftKey ? "shift+" : ""}${e.key.toLowerCase()}`

export function attachInput(host: HTMLElement, c: BoardController, o: InputOptions): () => void {
  let session: Session | null = null
  let spaceDown = false
  let queued: { p: Point; screen: Point } | null = null
  let raf = 0
  let held: string | null = null // the resize cursor stays while a handle is dragged, even if the pointer drifts off it

  const screenOf = (e: PointerEvent | WheelEvent | MouseEvent): Point => { const r = host.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
  // The cursor under the pointer: a handle's resize cursor, "move" over the selected body, else the tool's. Written to the host style (no React).
  const cursorAt = (p: Point): string => {
    if (c.pinAt(p)) return "pointer"
    const base = TOOLS[c.tool].cursor
    if (c.tool !== "select") return base
    const id = c.hit(p)
    const grab = c.grabAt(p)
    return hoverCursor({ box: c.resizeBox(), p, zoom: c.viewport.zoom, onBody: !!id && c.canEdit && c.selection.has(id), base, grab: grab && grabKey(grab) })
  }
  const setCursor = (value: string) => { if (host.style.cursor !== value) host.style.cursor = value }
  const flush = () => { raf = 0; if (queued && session) session.move(queued.p, queued.screen); queued = null }

  const down = (e: PointerEvent) => {
    host.focus()
    if (e.button === 2) return
    const screen = screenOf(e)
    const p = c.world(screen)
    c.noSnap = e.altKey || e.metaKey || e.ctrlKey
    host.setPointerCapture(e.pointerId)
    c.setPlacement(null) // a press ends the preview: a click inserts what it showed, a drag draws its own box
    held = cursorAt(p)
    const panning = e.button === 1 || spaceDown || c.tool === "hand"
    session = e.button === 1 || spaceDown ? panSession(c, screen) : TOOLS[c.tool].down(c, p, { shiftKey: e.shiftKey, screen })
    c.setInteracting(!!session && !panning) // moving the view keeps the floating bars; they follow the selection
  }
  const move = (e: PointerEvent) => {
    const screen = screenOf(e)
    const p = c.world(screen)
    c.noSnap = e.altKey || e.metaKey || e.ctrlKey // Alt/Option or Mod: drag free of the guides
    c.setPointer(p)
    if (!session) { c.setPlacement(c.placementAt(p)); c.setHoverFrame(HOVER[c.tool]?.(c, p) ?? null); setCursor(cursorAt(p)); return }
    if (held) setCursor(held)
    queued = { p, screen }
    if (!raf) raf = requestAnimationFrame(flush)
  }
  const up = (e: PointerEvent) => {
    if (!session) return
    cancelAnimationFrame(raf); raf = 0; queued = null
    const screen = screenOf(e)
    const s = session
    session = null
    held = null
    c.setInteracting(false)
    s.up(c.world(screen), screen)
    setCursor(cursorAt(c.world(screen)))
    if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId)
  }
  const cancelDrag = () => {
    cancelAnimationFrame(raf); raf = 0; queued = null
    session?.cancel?.()
    session = null
    held = null
    c.setInteracting(false)
  }
  const leave = () => { c.setPointer(null); c.setHoverFrame(null); c.setPlacement(null); if (!session) setCursor(TOOLS[c.tool].cursor) }
  const wheel = (e: WheelEvent) => {
    e.preventDefault()
    c.setPlacement(null)
    // A pinch sends small deltas, a mouse wheel notch sends +-100 (or 3 lines): cap it so a notch is one step, not 2.7x.
    if (e.ctrlKey || e.metaKey) c.zoomBy(Math.exp(-Math.max(-WHEEL_CAP, Math.min(WHEEL_CAP, e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY)) * 0.01), screenOf(e))
    else c.panBy(-e.deltaX, -e.deltaY)
  }
  // A double click edits the text under it; on empty space it does nothing (a shape comes only from its tool).
  // On a connector's pill it resets the route to automatic instead.
  const dbl = (e: MouseEvent) => {
    const p = c.world(screenOf(e))
    if (c.grabAt(p)?.kind === "segment") { c.resetRoute(); return }
    const id = c.hit(p) ?? c.tabAt(p)
    if (id) c.activate(id)
  }
  const menu = (e: MouseEvent) => {
    e.preventDefault()
    const p = c.world(screenOf(e))
    const pin = c.pinAt(p)
    if (pin) return o.onPinMenu({ x: e.clientX, y: e.clientY }, pin.id)
    const id = c.hit(p)
    if (id && !c.selection.has(id)) c.select([id])
    o.onMenu({ x: e.clientX, y: e.clientY }, id ? "element" : "background", p)
  }
  const key = (e: KeyboardEvent) => {
    if (typing(e)) return
    if (e.key === " ") { spaceDown = true; e.preventDefault(); return }
    if (e.key === "Escape" && session?.cancel) { cancelDrag(); e.preventDefault(); return } // Esc mid-drag puts it back, nothing else
    const chord = chordOf(e)
    const run = CHORDS[chord] ?? (!e.metaKey && !e.ctrlKey && !e.altKey ? LETTERS[e.key.toLowerCase()] : undefined)
    if (!run) return
    e.preventDefault()
    run(c)
  }
  // Clipboard events (Cmd/Ctrl+C, X, V reach us as these): a board's JSON for elements, a file for a picture.
  const copy = (e: ClipboardEvent, cut: boolean) => {
    if (typing(e)) return
    const text = cut ? c.cutText() : c.copyText()
    if (!text || !e.clipboardData) return
    e.clipboardData.setData("text/plain", text)
    e.preventDefault()
  }
  const paste = (e: ClipboardEvent) => {
    if (typing(e) || !c.canEdit || !e.clipboardData) return
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"))
    if (files.length) { e.preventDefault(); void c.addImages(files); return }
    if (c.pasteText(e.clipboardData.getData("text/plain"))) e.preventDefault()
  }
  const onCopy = (e: ClipboardEvent) => copy(e, false)
  const onCut = (e: ClipboardEvent) => copy(e, true)
  const keyUp = (e: KeyboardEvent) => { if (e.key === " ") spaceDown = false }

  // Esc leaves a creation tool even when the focus is not on the board (a tool button keeps it elsewhere).
  const onEscape = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented || c.tool === "select" || typing(e)) return
    c.setTool("select")
  }
  const handlers = [["pointerdown", down], ["pointermove", move], ["pointerup", up], ["pointercancel", up], ["pointerleave", leave], ["dblclick", dbl], ["contextmenu", menu], ["keydown", key], ["keyup", keyUp], ["copy", onCopy], ["cut", onCut], ["paste", paste]] as const
  for (const [name, fn] of handlers) host.addEventListener(name, fn as EventListener)
  host.addEventListener("wheel", wheel, { passive: false })
  document.addEventListener("keydown", onEscape)
  return () => {
    cancelAnimationFrame(raf)
    document.removeEventListener("keydown", onEscape)
    for (const [name, fn] of handlers) host.removeEventListener(name, fn as EventListener)
    host.removeEventListener("wheel", wheel)
  }
}
