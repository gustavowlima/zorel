// The comment tool, the pins and the orphan report against a real Yjs doc and a fake renderer.
import { type Board, byId, emptyBoard } from "@zorel/board-core"
import type { Thread } from "@zorel/client"
import { beforeEach, expect, test, vi } from "vitest"
import * as Y from "yjs"
import type { LiveRoom } from "../../shell/types"
import { BoardController, type Options } from "./controller"
import type { Overlay, Renderer } from "./renderer"
import { readBoard, writeBoard } from "./scene-sync"
import { TOOLS } from "./tools"
import { pinsOf } from "./pins"

let doc: Y.Doc
let overlay: Overlay | undefined
const renderer = (): Renderer => ({ mount() {}, setScene() {}, setViewport() {}, setOverlay: (o) => (overlay = o), refresh() {}, stats: () => ({ lastDrawMs: 0, drawn: 0, total: 0 }), destroy() {} })
const board = (): Board => ({ ...emptyBoard(), elements: [{ id: "el1", type: "rect", x: 100, y: 100, w: 200, h: 80, rotation: 0, frameId: null, style: { color: "default" }, text: "Plan" }] })
const thread = (id: string, anchor: object, extra: Partial<Thread> = {}): Thread => ({ id, artifact: "b", anchor: { kind: "board", v: 1, ...anchor }, author: { kind: "person", id: "u" }, status: "open", orphaned: false, createdAt: 1, lastAt: 1, rev: 1, count: 1, comments: [], ...extra }) as Thread
const open = (extra: Partial<Options> = {}, readOnly = false) => {
  const room: LiveRoom = { doc, awareness: { setLocal() {}, states: () => new Map(), onChange: () => () => {} } }
  const host = document.createElement("div")
  Object.defineProperty(host, "clientWidth", { value: 1000 })
  Object.defineProperty(host, "clientHeight", { value: 600 })
  return new BoardController({ room, readOnly, host, renderer: renderer(), onUi: () => {}, onSelection: () => {}, ...extra })
}
/** The centre of a pin as the overlay holds it now (the view was fitted, so world units are not screen pixels). */
const centre = (c: BoardController, id: string) => pinsOf(overlay!.pins!, byId(c.board), c.viewport.zoom).find((p) => p.id === id)!.at
const press = (c: BoardController, p: { x: number; y: number }) => { const s = TOOLS[c.tool].down(c, p, { shiftKey: false, screen: p }); s?.up(p, p) }

beforeEach(() => { doc = new Y.Doc(); writeBoard(doc, emptyBoard(), board(), "load"); overlay = undefined })

test("the comment tool: a click on empty canvas places a point pin, on an element or a frame anchors to it, then the select tool is back", () => {
  const onPlacePin = vi.fn()
  const c = open({ canComment: true, onPlacePin })
  c.sync()
  c.setTool("comment")
  press(c, { x: 600.4, y: 20 })
  expect(onPlacePin).toHaveBeenLastCalledWith({ kind: "board", v: 1, point: { x: 600, y: 20 } })
  expect(c.tool).toBe("select")
  c.setTool("comment")
  press(c, { x: 150, y: 140 })
  expect(onPlacePin).toHaveBeenLastCalledWith({ kind: "board", v: 1, element: "el1", point: { x: 150, y: 140 }, quote: "Plan" })
})

test("a drag is not a comment, and Esc (cancel) leaves the hover outline off", () => {
  const onPlacePin = vi.fn()
  const c = open({ canComment: true, onPlacePin })
  c.setTool("comment")
  const s = TOOLS.comment.down(c, { x: 10, y: 10 }, { shiftKey: false, screen: { x: 10, y: 10 } })!
  s.move({ x: 200, y: 200 }, { x: 200, y: 200 })
  s.up({ x: 200, y: 200 }, { x: 200, y: 200 })
  expect(onPlacePin).not.toHaveBeenCalled()
  const t = TOOLS.comment.down(c, { x: 10, y: 10 }, { shiftKey: false, screen: { x: 10, y: 10 } })!
  t.cancel?.()
  expect(onPlacePin).not.toHaveBeenCalled()
})

test("someone who may only comment (a read-only board) can use the comment tool but not the creation tools", () => {
  const onPlacePin = vi.fn()
  const c = open({ canComment: true, onPlacePin }, true)
  c.setTool("rect")
  expect(c.tool).toBe("select")
  c.setTool("comment")
  expect(c.tool).toBe("comment")
  press(c, { x: 5, y: 5 })
  expect(onPlacePin).toHaveBeenCalledTimes(1)
  expect(c.canUse("comment")).toBe(true)
  expect(c.canUse("note")).toBe(false)
})

test("someone who may not comment gets neither the tool nor a pin", () => {
  const onPlacePin = vi.fn()
  const c = open({ onPlacePin }, true)
  c.setTool("comment")
  expect(c.tool).toBe("select")
  c.commentOn(null, { x: 1, y: 1 })
  c.setTool("select")
  expect(onPlacePin).not.toHaveBeenCalled()
})

test("pins reach the overlay, a click on one opens its thread in the select and the comment tools, and a pin follows its element", () => {
  const onOpenPin = vi.fn()
  const c = open({ canComment: true, onOpenPin })
  c.sync()
  c.setComments([thread("t1", { element: "el1" }, { count: 3 }), thread("t2", { point: { x: 380, y: 60 } }), thread("done", { point: { x: 0, y: 0 } }, { status: "resolved" })], false, null)
  expect(overlay!.pins!.map((p) => [p.id, p.replies])).toEqual([["t1", 2], ["t2", 0]]) // the resolved one is hidden
  const at = centre(c, "t1")
  expect(c.pinAt(at)?.id).toBe("t1")
  press(c, at) // select tool
  expect(onOpenPin).toHaveBeenLastCalledWith("t1")
  expect(c.selection.size).toBe(0) // the press went to the pin, not to the element under it
  c.setTool("comment")
  press(c, centre(c, "t2"))
  expect(onOpenPin).toHaveBeenLastCalledWith("t2")
  // move the element: the pin goes with it
  const moved = readBoard(doc)
  writeBoard(doc, moved, { ...moved, elements: moved.elements.map((e) => ({ ...e, x: e.x + 30, y: e.y + 40 })) })
  c.sync()
  const after = centre(c, "t1")
  expect(after.y).toBeGreaterThan(at.y + 30)
  expect(c.pinAt(after)?.id).toBe("t1")
  expect(c.pinAt(at)).toBeNull()
})

test("the resolved filter shows resolved pins, and the open thread always shows", () => {
  const c = open({ canComment: true })
  const list = [thread("o", { point: { x: 1, y: 1 } }), thread("r", { point: { x: 500, y: 1 } }, { status: "resolved" })]
  c.setComments(list, true, null)
  expect(overlay!.pins!.map((p) => p.id)).toEqual(["o", "r"])
  expect(overlay!.pins!.find((p) => p.id === "r")!.resolved).toBe(true)
  c.setComments(list, false, "r")
  expect(overlay!.pins!.map((p) => p.id)).toEqual(["o", "r"])
  expect(overlay!.activePin).toBe("r")
})

test("a comment being written shows as the active pin until it is cleared", () => {
  const c = open({ canComment: true })
  c.setPending({ kind: "board", v: 1, point: { x: 10, y: 10 } })
  expect(overlay!.activePin).toBe("pending")
  expect(overlay!.pins!.map((p) => p.id)).toEqual(["pending"])
  c.setPending(null)
  expect(overlay!.pins).toEqual([])
})

test("deleting the element reports its thread as gone once; a point thread never; an undo brings it back", () => {
  const onOrphans = vi.fn()
  const c = open({ canComment: true, onOrphans })
  c.sync()
  c.setComments([thread("t1", { element: "el1" }), thread("t2", { point: { x: 5, y: 5 } })], false, null)
  expect(onOrphans).not.toHaveBeenCalled()
  c.select(["el1"])
  c.removeSelection()
  c.sync()
  expect(onOrphans).toHaveBeenCalledTimes(1)
  expect([...onOrphans.mock.calls[0]![0]]).toEqual(["t1"])
  c.setComments([thread("t1", { element: "el1" }), thread("t2", { point: { x: 5, y: 5 } })], true, null) // the same answer again: not told again
  expect(onOrphans).toHaveBeenCalledTimes(1)
  c.undo()
  c.sync()
  expect(onOrphans).toHaveBeenCalledTimes(2)
  expect(onOrphans.mock.calls[1]![0].size).toBe(0)
})

test("the pin of a deleted element stays, dim and dashed, where the element last was, and still opens its thread", () => {
  const onOpenPin = vi.fn()
  const c = open({ canComment: true, onOpenPin })
  c.sync()
  c.setComments([thread("t1", { element: "el1" })], false, null)
  const before = centre(c, "t1")
  c.select(["el1"])
  c.removeSelection()
  c.sync()
  expect(overlay!.pins!.map((p) => [p.id, p.orphan])).toEqual([["t1", true]])
  expect(centre(c, "t1")).toEqual(before)
  press(c, before)
  expect(onOpenPin).toHaveBeenLastCalledWith("t1")
  c.undo()
  c.sync()
  expect(overlay!.pins![0]!.orphan).toBeUndefined() // back on its element
})

test("nothing is reported while the board is still empty (a live room that has not filled yet)", () => {
  doc = new Y.Doc()
  const onOrphans = vi.fn()
  const c = open({ canComment: true, onOrphans })
  c.setComments([thread("t1", { element: "el1" })], false, null)
  c.sync()
  expect(onOrphans).not.toHaveBeenCalled()
})

test("locate: an element is selected and fitted, a point is centred, a gone target answers false", () => {
  const c = open({ canComment: true })
  c.sync()
  expect(c.locate({ kind: "board", v: 1, element: "el1" })).toBe(true)
  expect([...c.selection]).toEqual(["el1"])
  expect(c.locate({ kind: "board", v: 1, point: { x: 900, y: 900 } })).toBe(true)
  expect(c.world({ x: 500, y: 328 }).x).toBeCloseTo(900)
  expect(c.locate({ kind: "board", v: 1, element: "gone" })).toBe(false)
  expect(c.rank({ kind: "board", v: 1, element: "el1" })).toBeLessThan(c.rank({ kind: "board", v: 1, point: { x: 0, y: 900 } })!)
  expect(c.rank({ kind: "board", v: 1, element: "gone" })).toBeUndefined()
})

test("the selection's anchor is for one element only", () => {
  const c = open({ canComment: true })
  c.sync()
  expect(c.selectionAnchor()).toBeNull()
  c.select(["el1"])
  expect(c.selectionAnchor()).toEqual({ kind: "board", v: 1, element: "el1", point: { x: 100, y: 100 }, quote: "Plan" })
})

const drag = (c: BoardController, from: { x: number; y: number }, to: { x: number; y: number }) => {
  const s = TOOLS[c.tool].down(c, from, { shiftKey: false, screen: from })!
  s.move(to, to)
  return s
}

test("dragging a pin follows the pointer, and on release moves the thread: a point on empty canvas, the same element when dropped on it", () => {
  const onMovePin = vi.fn()
  const onOpenPin = vi.fn()
  const c = open({ canComment: true, onMovePin, onOpenPin })
  c.sync()
  c.setComments([thread("t2", { point: { x: 380, y: 60 } })], false, null)
  const at = centre(c, "t2")
  const to = { x: at.x + 40, y: at.y + 30 }
  const s = drag(c, at, to)
  expect(centre(c, "t2")).toEqual(to) // drawn at the pointer while dragging
  s.up(to, to)
  expect(onMovePin).toHaveBeenCalledWith("t2", { kind: "board", v: 1, point: { x: 420, y: 90 } })
  expect(onOpenPin).not.toHaveBeenCalled()
  // dropped on another element: still a plain point (the thread had no element)
  c.setComments([thread("t3", { element: "el1", point: { x: 150, y: 140 } })], false, null)
  const from = centre(c, "t3")
  const on = { x: 200, y: 150 } // inside el1
  const t = drag(c, from, on)
  t.up(on, on)
  expect(onMovePin).toHaveBeenLastCalledWith("t3", expect.objectContaining({ element: "el1", quote: "Plan" }))
  // dropped off the element: the target is let go
  c.setComments([thread("t3", { element: "el1", point: { x: 150, y: 140 } })], false, null)
  const off = { x: 380, y: 300 }
  drag(c, centre(c, "t3"), off).up(off, off)
  const last = onMovePin.mock.calls.at(-1)![1] as { element?: string; point?: unknown }
  expect(last.element).toBeUndefined()
  expect(last.point).toBeDefined()
})

test("a press that barely moves still opens the thread; Esc puts the pin back; a pin that may not be moved only opens", () => {
  const onMovePin = vi.fn()
  const onOpenPin = vi.fn()
  const c = open({ canComment: true, onMovePin, onOpenPin, canMovePin: (id) => id === "mine" })
  c.sync()
  c.setComments([thread("mine", { point: { x: 380, y: 60 } }), thread("theirs", { point: { x: 300, y: 40 } })], false, null)
  const at = centre(c, "mine")
  const small = { x: at.x + 1, y: at.y + 1 }
  drag(c, at, small).up(small, small)
  expect(onOpenPin).toHaveBeenCalledWith("mine")
  expect(onMovePin).not.toHaveBeenCalled()
  const away = { x: at.x + 80, y: at.y }
  drag(c, at, away).cancel?.()
  expect(centre(c, "mine")).toEqual(at)
  const other = centre(c, "theirs")
  const far = { x: other.x + 90, y: other.y }
  drag(c, other, far).up(far, far)
  expect(onMovePin).not.toHaveBeenCalled()
  expect(onOpenPin).toHaveBeenLastCalledWith("theirs")
})
