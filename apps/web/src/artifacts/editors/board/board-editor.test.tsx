// The board editor module: the shared contract, the toolbar and read-only behaviour on a room, and the version diff.
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { applyOps, emptyBoard, serialize } from "@zorel/board-core"
import { afterEach, expect, test, vi } from "vitest"
import { artifactOf, editorModuleContract } from "../editor-module.contract"
import { testRooms } from "../test-room"
import { countChanges } from "./diff"
import BoardModule from "./index"
import { readBoard, writeBoard } from "./scene-sync"

// The editor resolves agent names through a live resource even in an empty room.
vi.mock("../../../engine", async (load) => {
  const { engine } = await load<typeof import("../../../engine")>()
  return { engine: { ...engine, changes: () => () => {} } }
})

// jsdom has no ResizeObserver and no canvas: the board needs the first and draws on the second only in a real browser.
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement["getContext"]

editorModuleContract("board", () => import("./index"), "board", ["element", "background"])

afterEach(cleanup)
const Editor = BoardModule.Editor
const Diff = BoardModule.Diff

test("editable: a named toolbar with the tools, the canvas, and a tool toggles on press", () => {
  const [room] = testRooms(1)
  render(<Editor artifact={artifactOf("board")} room={room!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} />)
  expect(screen.getByRole("toolbar", { name: /board tools|ferramentas do quadro/i })).toBeTruthy()
  expect(screen.getByRole("toolbar", { name: /^zoom$/i })).toBeTruthy()
  expect(screen.getByRole("application")).toBeTruthy()
  const note = screen.getByRole("button", { name: /Nota|Note/ })
  fireEvent.click(note)
  expect(note.getAttribute("aria-pressed")).toBe("true")
})

test("read-only: drawing tools are disabled and the banner says so", () => {
  const [room] = testRooms(1)
  render(<Editor artifact={artifactOf("board")} room={room!} readOnly onSelection={vi.fn()} onMenu={vi.fn()} />)
  expect((screen.getByRole("button", { name: /Nota|Note/ }) as HTMLButtonElement).disabled).toBe(true)
  expect(screen.getByRole("status")).toBeTruthy()
})

const board = (text: string[]) => {
  let i = 0
  const r = applyOps(emptyBoard(), text.map((t) => ({ op: "add" as const, type: "note" as const, text: t })), () => `n${++i}`)
  if (!r.ok) throw new Error("ops")
  return r.board
}
const snap = (n: number, b: ReturnType<typeof board>) => ({ n, bytes: new TextEncoder().encode(serialize(b)), contentType: "application/json" })

test("the diff counts what was added, changed and removed", () => {
  const a = board(["um", "dois"])
  const b = { ...board(["um", "DOIS", "tres"]), elements: board(["um", "DOIS", "tres"]).elements }
  expect(countChanges(a, b)).toEqual({ added: 1, changed: 1, removed: 0 })
  expect(countChanges(b, a)).toEqual({ added: 0, changed: 1, removed: 1 })
})

test("the diff shows the board and its counts; the first version says so", () => {
  const { container, rerender } = render(<Diff from={snap(1, board(["um"]))} to={snap(2, board(["um", "dois"]))} />)
  expect(container.querySelector("img")?.getAttribute("src")).toContain("data:image/svg+xml")
  expect(container.textContent).toMatch(/1 (added|adicionados)/)
  rerender(<Diff from={{ n: 0, bytes: new Uint8Array(), contentType: "application/json" }} to={snap(1, board(["um"]))} />)
  expect(container.textContent).toMatch(/Primeira versão|First version/)
})

const withClipboard = (data: { text?: string; files?: File[] }) => {
  const set: Record<string, string> = {}
  const clipboardData = { files: data.files ?? [], getData: (t: string) => (t === "text/plain" ? (data.text ?? "") : ""), setData: (t: string, v: string) => { set[t] = v } }
  return { clipboardData, set }
}
const fire = (el: Element, type: "copy" | "cut" | "paste", data: ReturnType<typeof withClipboard>) => {
  const e = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(e, "clipboardData", { value: data.clipboardData })
  el.dispatchEvent(e)
  return e
}

test("copy puts the selection on the clipboard as board JSON, paste in another board adds it, a plain text paste is left alone", async () => {
  const [a, b] = testRooms(2)
  const start = applyOps(emptyBoard(), [{ op: "add", type: "note", text: "ideia" }], () => "n1")
  if (!start.ok) throw new Error("ops")
  writeBoard(a!.doc, emptyBoard(), start.board, "seed")
  const first = render(<Editor artifact={artifactOf("board")} room={a!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} />)
  const hostA = first.container.querySelector<HTMLElement>(".brd-host")!
  expect(fire(hostA, "copy", withClipboard({})).defaultPrevented).toBe(false) // nothing selected, nothing to copy
  fireEvent.keyDown(hostA, { key: "a", ctrlKey: true })
  const out = withClipboard({})
  expect(fire(hostA, "copy", out).defaultPrevented).toBe(true)
  expect(out.set["text/plain"]).toContain('"format":"zorel-board"')
  first.unmount()
  cleanup()
  const second = render(<Editor artifact={artifactOf("board")} room={b!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} />)
  const hostB = second.container.querySelector<HTMLElement>(".brd-host")!
  expect(fire(hostB, "paste", withClipboard({ text: "hello" })).defaultPrevented).toBe(false)
  expect(fire(hostB, "paste", withClipboard({ text: out.set["text/plain"]! })).defaultPrevented).toBe(true)
  expect(readBoard(b!.doc).elements.map((e) => e.text)).toEqual(["ideia", "ideia"]) // the test rooms are synced: the original plus the paste
})

test("the menus offer copy, cut and paste on an element and paste and image on the background; read-only disables the writes", () => {
  const ids = (menu: string, readOnly: boolean) => BoardModule.menus[menu]!({ readOnly, target: "x" }).flatMap((e) => (e.type === "item" ? [[e.id, !!e.disabled] as const] : []))
  expect(ids("element", false).map(([id]) => id)).toEqual(expect.arrayContaining(["copy", "cut", "paste"]))
  expect(ids("background", false).map(([id]) => id)).toEqual(expect.arrayContaining(["paste", "new:image"]))
  const ro = Object.fromEntries(ids("element", true))
  expect([ro.copy, ro.cut, ro.paste]).toEqual([false, true, true])
})

test("a board with elements shows the minimap in the corner; an empty one does not", async () => {
  const [room] = testRooms(1)
  const start = applyOps(emptyBoard(), [{ op: "add", type: "note", text: "ideia" }], () => "n1")
  if (!start.ok) throw new Error("ops")
  const empty = render(<Editor artifact={artifactOf("board")} room={room!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} />)
  expect(empty.container.querySelector(".brd-minimap")).toBeNull()
  expect(screen.getByText(/Pressione N|Press N/)).toBeTruthy()
  empty.unmount()
  const [full] = testRooms(1)
  writeBoard(full!.doc, emptyBoard(), start.board, "seed")
  const view = render(<Editor artifact={artifactOf("board")} room={full!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} />)
  await vi.waitFor(() => expect(view.container.querySelector(".brd-minimap")).toBeTruthy())
  const toggle = screen.getByRole("button", { name: /Minimap/ })
  fireEvent.click(toggle)
  expect(view.container.querySelector(".brd-minimap")).toBeNull()
  fireEvent.click(toggle)
  expect(view.container.querySelector(".brd-minimap")).toBeTruthy()
})

test("Mod+F in the board opens the find bar, which counts the elements whose text matches", async () => {
  const [room] = testRooms(1)
  const start = applyOps(emptyBoard(), [{ op: "add", type: "note", text: "ideia boa" }, { op: "add", type: "note", text: "outra ideia" }, { op: "add", type: "note", text: "nada" }], () => `n${Math.random()}`)
  if (!start.ok) throw new Error("ops")
  writeBoard(room!.doc, emptyBoard(), start.board, "seed")
  const view = render(<Editor artifact={artifactOf("board")} room={room!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} />)
  const host = view.container.querySelector<HTMLElement>(".brd-host")!
  host.focus()
  fireEvent.keyDown(host, { key: "f", ctrlKey: true })
  const field = await screen.findByRole("searchbox")
  fireEvent.change(field, { target: { value: "ideia" } })
  expect(await screen.findByText(/1\s*(\/|de|of)\s*2/)).toBeTruthy()
})
