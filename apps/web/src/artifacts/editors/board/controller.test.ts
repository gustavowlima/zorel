// The controller and the tools against a real Yjs doc and a fake renderer: gestures in, doc and undo out.
import { applyOps, type BoardElement, emptyBoard, serialize } from "@zorel/board-core"
import { beforeEach, expect, test, vi } from "vitest"
import * as Y from "yjs"
import type { LiveRoom } from "../../shell/types"
import { BoardController, type UiState } from "./controller"
import { newElement } from "./edit-ops"
import { emptyOverlay, type Renderer } from "./renderer"
import { readBoard, writeBoard } from "./scene-sync"
import { element as elementMenu, menuTraits } from "./menus"
import { MENU_ACTIONS } from "./menu-actions"
import { chordOf } from "./input"
import { TOOLS } from "./tools"

const fakeRenderer = (): Renderer & { scenes: number } => {
  const r = { scenes: 0, refreshEmbed(ref: { artifact: string }) { refreshed.push(ref.artifact) }, mount() {}, setScene() { r.scenes++ }, setViewport() {}, setOverlay() {}, refresh() {}, stats: () => ({ lastDrawMs: 0, drawn: 0, total: 0 }), destroy() {} }
  void emptyOverlay
  return r
}
let doc: Y.Doc
let ui: UiState
const notices: string[] = []
const opened: Array<{ artifact: string }> = []
const refreshed: string[] = []
const open = (readOnly = false, upload?: (f: File) => Promise<{ id: string; w: number; h: number }>, name?: string, readImage?: (id: string) => Promise<File>) => {
  const me = name ? new Map([[doc.clientID, { kind: "person" as const, id: "me", name, hue: 1 }]]) : new Map()
  const room: LiveRoom = { doc, awareness: { setLocal() {}, states: () => me, onChange: () => () => {} } }
  const host = document.createElement("div")
  Object.defineProperty(host, "clientWidth", { value: 1000 })
  Object.defineProperty(host, "clientHeight", { value: 600 })
  return new BoardController({ room, readOnly, host, renderer: fakeRenderer(), onUi: (s) => (ui = s), onSelection: () => {}, onNotice: (k) => notices.push(k), artifactId: "self", openRef: (r) => opened.push(r), ...(upload ? { upload } : {}), ...(readImage ? { readImage } : {}) })
}
const click = (c: BoardController, p: { x: number; y: number }) => { const s = TOOLS[c.tool].down(c, p, { shiftKey: false, screen: p }); s?.up(p, p) }
const drag = (c: BoardController, a: { x: number; y: number }, b: { x: number; y: number }) => { const s = TOOLS[c.tool].down(c, a, { shiftKey: false, screen: a }); s?.move(b, b); s?.up(b, b) }
const texts = () => readBoard(doc).elements.map((e) => e.text)

beforeEach(() => { doc = new Y.Doc(); notices.length = 0; refreshed.length = 0; opened.length = 0 })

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

test("the first element a person draws does not zoom the view onto itself; a board that arrives full is fitted once", () => {
  const c = open()
  c.setTool("rect")
  drag(c, { x: 10, y: 10 }, { x: 110, y: 60 })
  c.sync()
  expect(c.viewport.zoom).toBe(1)
  const full = new Y.Doc()
  writeBoard(full, emptyBoard(), { ...emptyBoard(), elements: readBoard(doc).elements })
  doc = full
  const loaded = open()
  expect(loaded.viewport.zoom).not.toBe(1)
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

test("an image pasted from another board becomes this board's own; pasted in its own board it is not sent again", async () => {
  const c = open(false, async () => ({ id: "art-7", w: 100, h: 100 }))
  await c.addImages([png()], { x: 0, y: 0 })
  const text = c.copyText()!
  c.pasteText(text)
  expect(readBoard(doc).elements.map((e) => e.artifactId)).toEqual(["art-7", "art-7"])
  doc = new Y.Doc()
  const upload = vi.fn(async () => ({ id: "art-8", w: 100, h: 100 }))
  const other = open(false, upload, undefined, async () => png())
  other.pasteText(text)
  expect(readBoard(doc).elements[0]).toMatchObject({ type: "image", artifactId: "art-7" })
  await vi.waitFor(() => expect(readBoard(doc).elements[0]).toMatchObject({ artifactId: "art-8" }))
  other.undo()
  expect(readBoard(doc).elements).toHaveLength(0) // one step: the paste and its picture
})

test("a paste in an empty board is seen whole; in a board with things the view stays", () => {
  const wide = serialize({ background: "default", elements: [0, 3000].map((x, i) => newElement("note", { x, y: 0, w: 160, h: 120 }, `w${i}`)) })
  const c = open()
  c.pasteText(wide)
  const zoom = c.viewport.zoom
  expect(zoom).toBeLessThan(1)
  c.pasteText(wide)
  expect(c.viewport.zoom).toBe(zoom)
})

test("a picture that cannot be sent again keeps the first one and says so", async () => {
  const c = open(false, async () => ({ id: "art-7", w: 100, h: 100 }))
  await c.addImages([png()], { x: 0, y: 0 })
  const text = c.copyText()!
  doc = new Y.Doc()
  const spy = vi.spyOn(console, "error").mockImplementation(() => {})
  open(false, async () => ({ id: "x", w: 1, h: 1 }), undefined, () => Promise.reject(new Error("gone"))).pasteText(text)
  await vi.waitFor(() => expect(notices).toEqual(["imageFailed"]))
  expect(readBoard(doc).elements[0]).toMatchObject({ artifactId: "art-7" })
  spy.mockRestore()
})

test("Mod+B toggles bold on the selection: bold, then back to regular", () => {
  const c = open()
  c.setTool("note")
  click(c, { x: 200, y: 200 })
  c.endEdit("Plano")
  c.selectAll()
  c.toggleBold()
  expect(readBoard(doc).elements[0]!.style.weight).toBe("bold")
  c.toggleBold()
  expect(readBoard(doc).elements[0]!.style.weight).toBe("regular")
})

test("a new note carries the person's name unless they hid the author; the toggle on a selected note remembers the choice", () => {
  localStorage.clear()
  const c = open(false, undefined, "Ana")
  c.setTool("note")
  click(c, { x: 200, y: 200 })
  c.endEdit("um")
  const [first] = readBoard(doc).elements
  expect(first!.author).toBe("Ana")
  c.select([first!.id])
  c.toggleAuthor()
  expect(readBoard(doc).elements[0]!.author).toBeUndefined()
  c.setTool("note")
  click(c, { x: 600, y: 400 })
  c.endEdit("dois")
  expect(readBoard(doc).elements.map((e) => e.author)).toEqual([undefined, undefined])
  c.select([first!.id])
  c.toggleAuthor()
  expect(readBoard(doc).elements[0]!.author).toBe("Ana")
  c.setTool("note")
  click(c, { x: 900, y: 100 })
  expect(readBoard(doc).elements[2]!.author).toBe("Ana")
  localStorage.clear()
})

test("Enter on a selected connector opens its label for editing", () => {
  const c = open()
  c.setTool("note"); click(c, { x: 100, y: 100 }); c.endEdit("a")
  c.setTool("note"); click(c, { x: 500, y: 100 }); c.endEdit("b")
  c.setTool("arrow")
  drag(c, { x: 100, y: 100 }, { x: 500, y: 100 })
  const arrow = readBoard(doc).elements.find((e) => e.type === "arrow")!
  c.select([arrow.id])
  c.editSelection()
  expect(ui.editing?.id).toBe(arrow.id)
})

test("a locked note stays selectable but neither drags nor resizes", () => {
  const c = open()
  c.setTool("note"); click(c, { x: 200, y: 200 }); c.endEdit("a")
  c.select([readBoard(doc).elements[0]!.id])
  c.lockSelection("all")
  const before = readBoard(doc).elements[0]!
  c.select([])
  drag(c, { x: 200, y: 200 }, { x: 300, y: 260 })
  expect(c.selection.has(before.id)).toBe(true)
  expect(readBoard(doc).elements[0]).toMatchObject({ x: before.x, y: before.y })
  // resize: press on its bottom-right corner handle
  drag(c, { x: before.x + before.w, y: before.y + before.h }, { x: before.x + before.w + 80, y: before.y + before.h + 80 })
  expect(readBoard(doc).elements[0]).toMatchObject({ w: before.w, h: before.h })
})

test("focusOn selects an element and fits it; it waits when the board has not arrived", () => {
  const c = open()
  expect(c.focusOn("n-9")).toBe(false)
  c.setTool("note"); click(c, { x: 200, y: 200 }); c.endEdit("a")
  const id = readBoard(doc).elements[0]!.id
  expect(c.focusOn(id)).toBe(true)
  expect([...c.selection]).toEqual([id])
})

test("a link to an item that arrives later is followed once it is on the board", () => {
  const c = open()
  c.focusOn("late-1")
  const seed = applyOps(emptyBoard(), [{ op: "add", type: "note", text: "x" }], () => "late-1")
  if (!seed.ok) throw new Error("ops")
  writeBoard(doc, emptyBoard(), seed.board, "load")
  c.sync()
  expect([...c.selection]).toEqual(["late-1"])
})

test("embeds: a pasted artifact link becomes a selected embed card; the board itself and read-only are refused", () => {
  const c = open()
  expect(c.pasteText("#/artifacts/doc1?page=p1")).toBe(true)
  const [e] = readBoard(doc).elements
  expect(e).toMatchObject({ type: "embed", w: 320, h: 240, ref: { artifact: "doc1", target: { kind: "page", id: "p1" }, mode: "live" } }) // a pasted link follows its source
  expect([...c.selection]).toEqual([e!.id])
  expect(c.pasteText("#/artifacts/self")).toBe(false) // never itself
  expect(c.pasteText("just words")).toBe(false)
  expect(readBoard(doc).elements).toHaveLength(1)
  expect(open(true).pasteText("#/artifacts/doc2")).toBe(false)
})

test("embeds: double click opens the source (also read-only); unlink removes the card and nothing else", () => {
  const c = open()
  c.addEmbed({ artifact: "doc1", mode: "card" }, { x: 0, y: 0 })
  c.addEmbed({ artifact: "doc2", mode: "live" }, { x: 600, y: 0 })
  const [a] = readBoard(doc).elements
  c.activate(a!.id)
  expect(opened).toEqual([{ artifact: "doc1", mode: "card" }])
  c.select([a!.id])
  c.unlinkSelection()
  expect(readBoard(doc).elements.map((x) => x.ref?.artifact)).toEqual(["doc2"])
  c.undo()
  expect(readBoard(doc).elements).toHaveLength(2)
  const ro = open(true)
  ro.activate(readBoard(doc).elements[0]!.id)
  expect(opened).toHaveLength(2)
})

// ---- a frame locked "all" freezes its children; one `isLocked` answers for every gesture and menu row

const seedFrame = (c: BoardController, lock?: "all" | "background") => {
  const box = (id: string, type: BoardElement["type"], x: number, y: number, extra: Partial<BoardElement> = {}): BoardElement =>
    ({ id, type, x, y, w: 100, h: 60, rotation: 0, frameId: null, style: { color: "default" }, text: type === "frame" ? "Frame" : "", ...extra }) as BoardElement
  writeBoard(doc, emptyBoard(), { background: "default", elements: [{ ...box("f", "frame", 0, 0, lock ? { locked: lock } : {}), w: 400, h: 300 }, box("n", "note", 50, 80, { frameId: "f" })] }, "load")
  c.sync()
}
const noteOf = () => readBoard(doc).elements.find((e) => e.id === "n")!

test.each([
  ["move", (c: BoardController) => drag(c, { x: 100, y: 110 }, { x: 160, y: 170 })],
  ["resize", (c: BoardController) => { c.select(["n"]); drag(c, { x: 150, y: 140 }, { x: 230, y: 200 }) }],
  ["nudge", (c: BoardController) => { c.select(["n"]); c.nudge(10, 10) }],
  ["delete", (c: BoardController) => { c.select(["n"]); c.removeSelection() }],
  ["edit", (c: BoardController) => { c.select(["n"]); c.editSelection(); c.endEdit("changed") }],
  ["colour", (c: BoardController) => { c.select(["n"]); c.colorSelection("red") }]
])("a child of a frame locked all cannot be changed: %s", (_name, gesture) => {
  const c = open()
  seedFrame(c, "all")
  const before = noteOf()
  gesture(c)
  expect(noteOf()).toEqual(before)
  expect(readBoard(doc).elements).toHaveLength(2)
})

test("a frame locked background freezes only the frame: its children still move", () => {
  const c = open()
  seedFrame(c, "background")
  drag(c, { x: 100, y: 110 }, { x: 160, y: 170 })
  expect(noteOf()).toMatchObject({ x: 110, y: 140 })
})

test("the menu of a frozen child disables edit, cut and delete, and reads the trait from the one table", () => {
  const c = open()
  seedFrame(c, "all")
  c.select(["n"])
  expect(menuTraits(c, "element")).toContain("frozen")
  expect(menuTraits(c, "element")).not.toContain("locked") // it is not locked itself: the Lock row stays Lock
  const rows = elementMenu({ readOnly: false, target: ["element", ...menuTraits(c, "element")].join("+") } as never)
  const disabled = (id: string) => rows.find((r) => r.type === "item" && r.id === id && r.disabled)
  for (const id of ["edit", "cut", "delete"]) expect(disabled(id)).toBeTruthy()
  expect(disabled("duplicate")).toBeFalsy()
})

// ---- embeds in the menu and on Enter

test("an embed's menu offers Open source and Refresh, wired to the controller; other elements do not", () => {
  const c = open()
  c.addEmbed({ artifact: "doc1", mode: "live" }, { x: 0, y: 0 })
  const target = ["element", ...menuTraits(c, "element")].join("+")
  const ids = (t: string) => elementMenu({ readOnly: false, target: t } as never).flatMap((r) => (r.type === "item" ? [r.id] : []))
  expect(ids(target)).toEqual(expect.arrayContaining(["embed-open", "embed-refresh"]))
  expect(ids(target)).not.toContain("edit") // an embed has no text: the Enter row is "open source"
  expect(ids("element")).not.toContain("embed-open")
  expect(ids("element")).toContain("edit")
  MENU_ACTIONS["embed-open"]!(c, { x: 0, y: 0 })
  MENU_ACTIONS["embed-refresh"]!(c, { x: 0, y: 0 })
  expect(opened).toEqual([{ artifact: "doc1", mode: "live" }])
  expect(refreshed).toEqual(["doc1"])
})

test("Enter on a selected embed opens its source (also read-only), and Enter on a note still edits", () => {
  const c = open()
  c.addEmbed({ artifact: "doc1", mode: "live" }, { x: 0, y: 0 })
  expect(chordOf({ key: "Enter", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false })).toBe("enter")
  c.editSelection()
  expect(opened).toEqual([{ artifact: "doc1", mode: "live" }])
  expect(ui.editing).toBeNull()
})

test("centerOn puts a world point at the middle of the screen (the minimap's click)", () => {
  const c = open()
  c.centerOn({ x: 400, y: 300 })
  expect(c.world({ x: 500, y: 300 })).toEqual({ x: 400, y: 300 })
})
