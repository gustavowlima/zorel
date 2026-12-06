// Pointer, wheel and keyboard on the board's host element, apart from rendering (spec 044 Appendix A). Pointer events
// are applied at most once per animation frame (a burst of moves is coalesced), a drag is one session, and the
// keyboard maps through a table. This file turns browser events into controller calls and nothing else.
import type { Point } from "@zorel/board-core"
import type { BoardController, Tool } from "./controller"
import { panSession, type Session, TOOLS } from "./tools"

export interface InputOptions { onMenu(at: { x: number; y: number }, target: "element" | "background", world: Point): void }

const TOOL_KEYS: Readonly<Record<string, Tool>> = { v: "select", h: "hand", n: "note", t: "text", r: "rect", o: "ellipse", d: "diamond", f: "frame", a: "arrow", p: "freehand" }

// Key chord -> action. `mod` is Cmd on macOS and Ctrl elsewhere. Arrow keys nudge by 1 (shift: 10) board units.
const CHORDS: Readonly<Record<string, (c: BoardController) => void>> = {
  "mod+z": (c) => c.undo(),
  "mod+shift+z": (c) => c.redo(),
  "mod+y": (c) => c.redo(),
  "mod+d": (c) => c.duplicateSelection(),
  "mod+a": (c) => c.selectAll(),
  "mod+0": (c) => c.fitAll(),
  "mod+=": (c) => c.zoomBy(1.25),
  "mod+-": (c) => c.zoomBy(0.8),
  delete: (c) => c.removeSelection(),
  backspace: (c) => c.removeSelection(),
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

  const screenOf = (e: PointerEvent | WheelEvent | MouseEvent): Point => { const r = host.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
  const flush = () => { raf = 0; if (queued && session) session.move(queued.p, queued.screen); queued = null }

  const down = (e: PointerEvent) => {
    host.focus()
    if (e.button === 2) return
    const screen = screenOf(e)
    const p = c.world(screen)
    host.setPointerCapture(e.pointerId)
    session = e.button === 1 || spaceDown ? panSession(c, screen) : TOOLS[c.tool].down(c, p, { shiftKey: e.shiftKey, screen })
  }
  const move = (e: PointerEvent) => {
    const screen = screenOf(e)
    const p = c.world(screen)
    c.setPointer(p)
    if (!session) return
    queued = { p, screen }
    if (!raf) raf = requestAnimationFrame(flush)
  }
  const up = (e: PointerEvent) => {
    if (!session) return
    cancelAnimationFrame(raf); raf = 0; queued = null
    const screen = screenOf(e)
    const s = session
    session = null
    s.up(c.world(screen), screen)
    if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId)
  }
  const leave = () => c.setPointer(null)
  const wheel = (e: WheelEvent) => {
    e.preventDefault()
    if (e.ctrlKey || e.metaKey) c.zoomBy(Math.exp(-e.deltaY * 0.01), screenOf(e))
    else c.panBy(-e.deltaX, -e.deltaY)
  }
  const dbl = (e: MouseEvent) => {
    const p = c.world(screenOf(e))
    const id = c.hit(p)
    if (id) c.beginEdit(id)
    else if (c.canEdit) { TOOLS.note.down(c, p, { shiftKey: false, screen: screenOf(e) })?.up(p, screenOf(e)) }
  }
  const menu = (e: MouseEvent) => {
    e.preventDefault()
    const p = c.world(screenOf(e))
    const id = c.hit(p)
    if (id && !c.selection.has(id)) c.select([id])
    o.onMenu({ x: e.clientX, y: e.clientY }, id ? "element" : "background", p)
  }
  const key = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return
    if (e.key === " ") { spaceDown = true; e.preventDefault(); return }
    const chord = chordOf(e)
    const run = CHORDS[chord] ?? (!e.metaKey && !e.ctrlKey && !e.altKey ? (() => { const t = TOOL_KEYS[e.key.toLowerCase()]; return t ? () => c.setTool(t) : undefined })() : undefined)
    if (!run) return
    e.preventDefault()
    run(c)
  }
  // Clipboard events (Cmd/Ctrl+C, X, V reach us as these): a board's JSON for elements, a file for a picture.
  const typing = (e: Event) => e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement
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

  host.addEventListener("pointerdown", down)
  host.addEventListener("pointermove", move)
  host.addEventListener("pointerup", up)
  host.addEventListener("pointercancel", up)
  host.addEventListener("pointerleave", leave)
  host.addEventListener("wheel", wheel, { passive: false })
  host.addEventListener("dblclick", dbl)
  host.addEventListener("contextmenu", menu)
  host.addEventListener("keydown", key)
  host.addEventListener("keyup", keyUp)
  host.addEventListener("copy", onCopy)
  host.addEventListener("cut", onCut)
  host.addEventListener("paste", paste)
  return () => {
    cancelAnimationFrame(raf)
    for (const [name, fn] of [["pointerdown", down], ["pointermove", move], ["pointerup", up], ["pointercancel", up], ["pointerleave", leave], ["dblclick", dbl], ["contextmenu", menu], ["keydown", key], ["keyup", keyUp], ["copy", onCopy], ["cut", onCut], ["paste", paste]] as const) host.removeEventListener(name, fn as EventListener)
    host.removeEventListener("wheel", wheel)
  }
}
