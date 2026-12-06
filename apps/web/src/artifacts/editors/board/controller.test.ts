// The controller and the tools against a real Yjs doc and a fake renderer: gestures in, doc and undo out.
import { applyOps, emptyBoard } from "@zorel/board-core"
import { beforeEach, expect, test, vi } from "vitest"
import * as Y from "yjs"
import type { LiveRoom } from "../../shell/types"
import { BoardController, type UiState } from "./controller"
import { emptyOverlay, type Renderer } from "./renderer"
import { readBoard, writeBoard } from "./scene-sync"
import { TOOLS } from "./tools"

const fakeRenderer = (): Renderer & { scenes: number } => {
  const r = { scenes: 0, mount() {}, setScene() { r.scenes++ }, setViewport() {}, setOverlay() {}, refresh() {}, stats: () => ({ lastDrawMs: 0, drawn: 0, total: 0 }), destroy() {} }
  void emptyOverlay
  return r
}
let doc: Y.Doc
let ui: UiState
const notices: string[] = []
const open = (readOnly = false, upload?: (f: File) => Promise<{ id: string; w: number; h: number }>) => {
  const room: LiveRoom = { doc, awareness: { setLocal() {}, states: () => new Map(), onChange: () => () => {} } }
  const host = document.createElement("div")
  Object.defineProperty(host, "clientWidth", { value: 1000 })
  Object.defineProperty(host, "clientHeight", { value: 600 })
  return new BoardController({ room, readOnly, host, renderer: fakeRenderer(), onUi: (s) => (ui = s), onSelection: () => {}, onNotice: (k) => notices.push(k), ...(upload ? { upload } : {}) })
}
const click = (c: BoardController, p: { x: number; y: number }) => { const s = TOOLS[c.tool].down(c, p, { shiftKey: false, screen: p }); s?.up(p, p) }
const drag = (c: BoardController, a: { x: number; y: number }, b: { x: number; y: number }) => { const s = TOOLS[c.tool].down(c, a, { shiftKey: false, screen: a }); s?.move(b, b); s?.up(b, b) }
const texts = () => readBoard(doc).elements.map((e) => e.text)

beforeEach(() => { doc = new Y.Doc(); notices.length = 0 })

test("a click with the note tool drops a note and opens it for typing; the text lands in the doc", () => {
  const c = open()
  c.setTool("note")
  click(c, { x: 200, y: 200 })
  const [note] = readBoard(doc).elements
  expect(note).toMatchObject({ type: "note", x: 120, y: 140 })
  expect(ui.editing?.id).toBe(note!.id)
  expect(c.tool).toBe("select")
  c.endEdit("Plano")
  expect(texts()).toEqual(["Plano"])
})

test("dragging with a shape tool draws a box of that size", () => {
  const c = open()
  c.setTool("rect")
  drag(c, { x: 10, y: 10 }, { x: 210, y: 110 })
  expect(readBoard(doc).elements[0]).toMatchObject({ type: "rect", x: 10, y: 10, w: 200, h: 100 })
})

test("moving an element is one undo unit; undo puts it back", () => {
  const c = open()
  c.setTool("note"); click(c, { x: 200, y: 200 }); c.endEdit("a")
  const start = readBoard(doc).elements[0]!
  c.setTool("select")
  drag(c, { x: 200, y: 200 }, { x: 300, y: 260 })
  expect(readBoard(doc).elements[0]).toMatchObject({ x: start.x + 100, y: start.y + 60 })
  c.undo()
  expect(readBoard(doc).elements[0]).toMatchObject({ x: start.x, y: start.y })
})

test("the arrow tool joins two shapes; deleting one takes the arrow too", () => {
  const c = open()
  c.setTool("note"); click(c, { x: 100, y: 100 }); c.endEdit("a")
  c.setTool("note"); click(c, { x: 500, y: 100 }); c.endEdit("b")
  c.setTool("arrow")
  drag(c, { x: 100, y: 100 }, { x: 500, y: 100 })
  const arrow = readBoard(doc).elements.find((e) => e.type === "arrow")!
  expect(arrow.from && "shape" in arrow.from).toBe(true)
  expect(arrow.to && "shape" in arrow.to).toBe(true)
  c.select([readBoard(doc).elements[0]!.id])
  c.removeSelection()
  expect(readBoard(doc).elements.some((e) => e.type === "arrow")).toBe(false)
})

test("the pencil makes a stroke from the points it passed", () => {
  const c = open()
  c.setTool("freehand")
  const s = TOOLS.freehand.down(c, { x: 10, y: 10 }, { shiftKey: false, screen: { x: 10, y: 10 } })!
  for (const p of [{ x: 30, y: 20 }, { x: 60, y: 50 }, { x: 90, y: 40 }]) s.move(p, p)
  s.up({ x: 90, y: 40 }, { x: 90, y: 40 })
  expect(readBoard(doc).elements[0]).toMatchObject({ type: "freehand", x: 10, y: 10, w: 80, h: 40 })
})

test("a read-only board refuses tools and moves but still selects", () => {
  const seed = applyOps(emptyBoard(), [{ op: "add", type: "note", text: "x" }], () => "n-1")
  if (!seed.ok) throw new Error("ops")
  writeBoard(doc, emptyBoard(), seed.board, "load")
  const c = open(true)
  c.setTool("note")
  expect(c.tool).toBe("select")
  const el = readBoard(doc).elements[0]!
  drag(c, { x: el.x + 10, y: el.y + 10 }, { x: el.x + 200, y: el.y + 200 })
  expect(readBoard(doc).elements[0]).toMatchObject({ x: el.x, y: el.y })
  expect(c.selection.has("n-1")).toBe(true)
})

test("an agent's write shows up and the person's undo leaves it alone", async () => {
  const c = open()
  c.setTool("note"); click(c, { x: 100, y: 100 }); c.endEdit("mine")
  const before = readBoard(doc)
  const r = applyOps(before, [{ op: "add", type: "note", text: "agent" }], () => "ag-1")
  if (!r.ok) throw new Error("ops")
  writeBoard(doc, before, r.board, "agent:a1")
  await new Promise((done) => requestAnimationFrame(() => done(null)))
  expect(c.board.elements.map((e) => e.text)).toEqual(["mine", "agent"])
  c.undo()
  expect(texts()).toEqual(["agent"])
})

test("an empty free text is removed when typing ends", () => {
  const c = open()
  c.setTool("text"); click(c, { x: 100, y: 100 })
  c.endEdit("   ")
  expect(readBoard(doc).elements).toHaveLength(0)
})

const seed = (c: BoardController) => {
  c.setTool("note"); click(c, { x: 100, y: 100 }); c.endEdit("uno")
  c.setTool("note"); click(c, { x: 400, y: 100 }); c.endEdit("dos")
}

test("copy then paste adds copies, selected, a step away; pasting again steps further; one undo unit each", () => {
  const c = open()
  seed(c)
  c.select([readBoard(doc).elements[0]!.id])
  const text = c.copyText()!
  expect(c.pasteText(text)).toBe(true)
  expect(texts()).toEqual(["uno", "dos", "uno"])
  const [orig, , first] = readBoard(doc).elements
  expect(first).toMatchObject({ x: orig!.x + 24, y: orig!.y + 24 })
  expect([...c.selection]).toEqual([first!.id])
  c.pasteText(text)
  expect(readBoard(doc).elements[3]).toMatchObject({ x: orig!.x + 48, y: orig!.y + 48 })
  c.undo()
  expect(texts()).toEqual(["uno", "dos", "uno"])
})

test("a paste lands centred on the pointer when it is over the board", () => {
  const c = open()
  seed(c)
  c.select([readBoard(doc).elements[0]!.id])
  const text = c.copyText()!
  c.setPointer({ x: 1000, y: 800 })
  c.pasteText(text)
  const pasted = readBoard(doc).elements[2]!
  expect([pasted.x + pasted.w / 2, pasted.y + pasted.h / 2]).toEqual([1000, 800])
})

test("a paste works between boards: same text, other doc; the source board is untouched", () => {
  const a = open()
  seed(a)
  a.selectAll()
  const text = a.copyText()!
  doc = new Y.Doc()
  const b = open()
  expect(b.pasteText(text)).toBe(true)
  expect(texts()).toEqual(["uno", "dos"])
})

test("cut removes the selection and returns the text; read-only copies but never cuts or pastes", () => {
  const c = open()
  seed(c)
  c.selectAll()
  const text = c.cutText()!
  expect(texts()).toEqual([])
  c.pasteText(text)
  expect(texts()).toEqual(["uno", "dos"])
  const ro = open(true)
  ro.selectAll()
  expect(ro.copyText()).not.toBeNull()
  expect(ro.cutText()).toBeNull()
  expect(ro.pasteText(text)).toBe(false)
  expect(texts()).toEqual(["uno", "dos"])
})

test("text that is not a board is not a paste", () => {
  const c = open()
  expect(c.pasteText("hello")).toBe(false)
  expect(c.pasteText("")).toBe(false)
  expect(texts()).toEqual([])
})

const png = (name = "a.png", size = 100) => new File([new Uint8Array(size).fill(1)], name, { type: "image/png" })

test("an image file is uploaded and lands as an image element with the artifact, sized by the picture", async () => {
  const c = open(false, async () => ({ id: "art-1", w: 960, h: 480 }))
  await c.addImages([png()], { x: 500, y: 500 })
  expect(readBoard(doc).elements).toHaveLength(1)
  expect(readBoard(doc).elements[0]).toMatchObject({ type: "image", artifactId: "art-1", w: 480, h: 240, x: 260, y: 380, text: "a.png" })
  expect(c.selection.size).toBe(1)
})

test("an upload in flight shows a ghost box; a failed upload leaves nothing and tells the person", async () => {
  let fail!: (e: Error) => void
  const c = open(false, () => new Promise((_, reject) => { fail = reject }))
  const spy = vi.spyOn(console, "error").mockImplementation(() => {})
  const done = c.addImages([png()], { x: 0, y: 0 })
  expect(c.busy).toBe(true)
  fail(new Error("boom"))
  await done
  expect(c.busy).toBe(false)
  expect(readBoard(doc).elements).toHaveLength(0)
  expect(notices).toEqual(["imageFailed"])
  spy.mockRestore()
})

test("a file that is not an image, or is read-only, never reaches the server", async () => {
  const upload = vi.fn(async () => ({ id: "x", w: 1, h: 1 }))
  const c = open(false, upload)
  await c.addImages([new File(["x"], "a.txt", { type: "text/plain" })], { x: 0, y: 0 })
  expect(notices).toEqual(["imageRefused"])
  await open(true, upload).addImages([png()], { x: 0, y: 0 })
  expect(upload).not.toHaveBeenCalled()
})

test("an image copied from one board pastes into another with the same artifact", async () => {
  const c = open(false, async () => ({ id: "art-7", w: 100, h: 100 }))
  await c.addImages([png()], { x: 0, y: 0 })
  const text = c.copyText()!
  doc = new Y.Doc()
  const other = open()
  other.pasteText(text)
  expect(readBoard(doc).elements[0]).toMatchObject({ type: "image", artifactId: "art-7" })
})
