import { emptyBoard } from "@zorel/board-core"
import { beforeEach, expect, test, vi } from "vitest"
import * as Y from "yjs"
import type { LiveRoom } from "../../shell/types"
import { BoardController } from "./controller"
import { attachInput } from "./input"
import type { Overlay, Renderer } from "./renderer"
import { readBoard, writeBoard } from "./scene-sync"

test("one mouse-wheel notch with Ctrl zooms a step, not 2.7x; a small pinch delta stays small", () => {
  const zoomBy = vi.fn()
  const host = document.createElement("div")
  attachInput(host, { zoomBy, panBy: vi.fn(), setPlacement: vi.fn(), setInteracting: vi.fn() } as unknown as BoardController, { onMenu: vi.fn(), onPinMenu: vi.fn() })
  host.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, cancelable: true }))
  host.dispatchEvent(new WheelEvent("wheel", { deltaY: -3, ctrlKey: true, cancelable: true }))
  const [notch, pinch] = zoomBy.mock.calls.map(([f]) => f as number)
  expect(notch).toBeGreaterThan(1)
  expect(notch).toBeLessThan(1.4)
  expect(pinch).toBeCloseTo(Math.exp(0.03))
})

// ---- pointer behaviour against a real controller and a fake renderer

let overlay: Overlay
let doc: Y.Doc
const setup = () => {
  doc = new Y.Doc()
  const renderer: Renderer = { mount() {}, setScene() {}, setViewport() {}, setOverlay(o) { overlay = o }, refresh() {}, stats: () => ({ lastDrawMs: 0, drawn: 0, total: 0 }), destroy() {} }
  const room: LiveRoom = { doc, awareness: { setLocal() {}, states: () => new Map(), onChange: () => () => {} } }
  const host = document.createElement("div")
  Object.defineProperty(host, "clientWidth", { value: 1000 })
  Object.defineProperty(host, "clientHeight", { value: 600 })
  Object.assign(host, { setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => false, focus() {} })
  const c = new BoardController({ room, readOnly: false, host, renderer, onUi() {}, onSelection() {} })
  attachInput(host, c, { onMenu() {}, onPinMenu() {} })
  // Coordinates are the board's; the view may have been fitted, so they go through the viewport.
  const fire = (type: string, x: number, y: number) => {
    const v = c.viewport
    host.dispatchEvent(new MouseEvent(type, { clientX: x * v.zoom + v.panX, clientY: y * v.zoom + v.panY, bubbles: true, cancelable: true }))
  }
  return { c, host, fire }
}
beforeEach(() => vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { cb(0); return 1 }))

const withRect = () => {
  const s = setup()
  writeBoard(doc, emptyBoard(), { background: "default", elements: [{ id: "r", type: "rect", x: 100, y: 100, w: 200, h: 100, rotation: 0, frameId: null, style: { color: "blue" }, text: "" }] })
  s.c.sync()
  s.c.select(["r"])
  return s
}

test("the cursor follows the handles: diagonals on corners, move on the body, the tool's cursor elsewhere", () => {
  const { host, fire } = withRect()
  fire("pointermove", 100, 100)
  expect(host.style.cursor).toBe("nwse-resize")
  fire("pointermove", 300, 100)
  expect(host.style.cursor).toBe("nesw-resize")
  fire("pointermove", 200, 150)
  expect(host.style.cursor).toBe("move")
  fire("pointermove", 600, 500)
  expect(host.style.cursor).toBe("default")
  fire("pointermove", 100, 200)
  fire("pointerleave", 0, 0)
  expect(host.style.cursor).toBe("default")
})

test("dragging a handle keeps the resize cursor even when the pointer leaves it", () => {
  const { host, fire } = withRect()
  fire("pointerdown", 300, 200)
  fire("pointermove", 450, 330)
  expect(host.style.cursor).toBe("nwse-resize")
  fire("pointerup", 450, 330)
  fire("pointermove", 900, 550)
  expect(host.style.cursor).toBe("default")
})

test("a creation tool previews what a click inserts; the click inserts exactly that", () => {
  const { c, fire } = setup()
  c.setTool("note")
  fire("pointermove", 400, 300)
  const ghost = overlay.placement!
  expect(ghost).toMatchObject({ type: "note", x: 320, y: 240, w: 160, h: 120 })
  fire("pointerdown", 400, 300)
  expect(overlay.placement ?? null).toBeNull()
  fire("pointerup", 400, 300)
  const [made] = readBoard(doc).elements
  expect(made).toMatchObject({ type: "note", x: ghost.x, y: ghost.y, w: ghost.w, h: ghost.h })
  expect(overlay.placement ?? null).toBeNull() // editing the new note: no preview
})

test("the preview uses the tool's options (kind and colour)", () => {
  const { c, fire } = setup()
  c.setPrefs("shape", { shape: "hexagon", color: "teal" })
  c.setTool("shape")
  fire("pointermove", 400, 300)
  expect(overlay.placement).toMatchObject({ type: "rect", shape: "hexagon", style: { color: "teal" } })
  fire("pointerdown", 400, 300)
  fire("pointerup", 400, 300)
  expect(readBoard(doc).elements[0]).toMatchObject({ type: "rect", shape: "hexagon", style: { color: "teal" } })
})

test("a drag draws from its own rectangle and the preview is gone", () => {
  const { c, fire } = setup()
  c.setTool("rect")
  fire("pointermove", 50, 50)
  expect(overlay.placement).toBeTruthy()
  fire("pointerdown", 50, 50)
  fire("pointermove", 250, 170)
  expect(overlay.placement ?? null).toBeNull()
  fire("pointerup", 250, 170)
  expect(readBoard(doc).elements[0]).toMatchObject({ type: "rect", x: 50, y: 50, w: 200, h: 120 })
})

test("no preview on leave, for select/hand/arrow/freehand, or while editing", () => {
  const { c, fire } = setup()
  c.setTool("frame")
  fire("pointermove", 100, 100)
  expect(overlay.placement).toBeTruthy()
  fire("pointerleave", 0, 0)
  expect(overlay.placement ?? null).toBeNull()
  for (const tool of ["select", "hand", "arrow", "freehand"] as const) {
    c.setTool(tool)
    fire("pointermove", 100, 100)
    expect(overlay.placement ?? null).toBeNull()
  }
})

test("over a \"+\" dot the cursor is a crosshair; a drag from it makes a connector and Esc mid-drag leaves nothing", () => {
  const { c, host, fire } = withRect()
  const dot = 300 + 20 / c.viewport.zoom
  fire("pointermove", dot, 150)
  expect(host.style.cursor).toBe("crosshair")
  fire("pointerdown", dot, 150)
  fire("pointermove", dot + 100, 400)
  host.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
  fire("pointerup", dot + 100, 400)
  expect(readBoard(doc).elements.map((e) => e.id)).toEqual(["r"])
  expect([...c.selection]).toEqual(["r"]) // Esc only ended the drag: the selection stays
  fire("pointerdown", dot, 150)
  fire("pointermove", dot + 100, 400)
  fire("pointerup", dot + 100, 400)
  expect(readBoard(doc).elements.filter((e) => e.type === "arrow")).toHaveLength(1)
})
