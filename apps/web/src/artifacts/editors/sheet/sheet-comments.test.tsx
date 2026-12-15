// The sheet's comments in the editor: a marker on the cell, it follows an insert above, a deleted row is told to the engine once,
// and a person with comment access (a read-only grid) can still start a thread on the selection.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createCommentStore, type Thread } from "@zorel/client"
import { createWorkbook } from "@zorel/sheet-core"
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest"
import { CommentsProvider, useCommentsHost } from "../../comments/use-comments"
import { MenuHost } from "../../shell/menu-host"
import type { LiveRoom } from "../../shell/types"
import { artifactOf } from "../editor-module.contract"
import { testRooms } from "../test-room"
import { anchorOf } from "./comment-anchors"
import { SheetEditor } from "./editor"
import SheetModule from "./index"
import { readWorkbook, writeWorkbook } from "./live-doc"
import { SheetModel } from "./model"

const setOrphaned = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({})))
vi.mock("../../../engine", () => ({ engine: { comments: { setOrphaned }, panels: { team: async () => undefined, agents: async () => [] } } }))

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} })
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 900 })
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 600 })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const thread = (id: string, anchor: Thread["anchor"], status: Thread["status"] = "open"): Thread => ({
  id, artifact: "s1", author: { kind: "person", id: "p1" }, status, orphaned: false, createdAt: 1, lastAt: 1, rev: 1, count: 1, anchor,
  comments: [{ id: `${id}-c`, thread: id, author: { kind: "person", id: "p1" }, body: "Why?", createdAt: 1, mentions: [] }]
})

let seen: ReturnType<typeof useCommentsHost> = null
const Probe = () => {
  seen = useCommentsHost()
  return null
}

function mount(access: "edit" | "comment", build: (room: LiveRoom) => Thread[]) {
  const [room] = testRooms(1)
  writeWorkbook(room!.doc, createWorkbook({ rows: 40, cols: 12 }), "seed")
  const threads = build(room!)
  const api = { list: async () => threads, start: vi.fn(), reply: vi.fn(), resolve: vi.fn(), reopen: vi.fn(), edit: vi.fn(), remove: vi.fn() }
  const store = createCommentStore(api as never, undefined, { retryMs: 1e9 })
  const artifact = { ...artifactOf("sheet"), id: "s1", access }
  const readOnly = access !== "edit"
  const view = render(
    <CommentsProvider artifact={artifact} store={store}>
      <Probe />
      <MenuHost menus={SheetModule.menus} readOnly={readOnly}>{(onMenu) => <SheetEditor artifact={artifact} room={room!} readOnly={readOnly} onSelection={vi.fn()} onMenu={onMenu} />}</MenuHost>
    </CommentsProvider>
  )
  return { room: room!, ...view }
}
const cellThread = (room: LiveRoom, r: number, c: number, id = "t1") => {
  const tab = readWorkbook(room.doc).tabs[readWorkbook(room.doc).tabOrder[0]!]!
  return thread(id, anchorOf(tab, { r1: r, c1: c, r2: r, c2: c }, "Revenue")!)
}
const marks = () => [...document.querySelectorAll<HTMLElement>("[data-sheet-hook=mark]")].map((el) => [el.getAttribute("aria-label"), el.style.top])
const structure = (room: LiveRoom, ops: Parameters<SheetModel["structure"]>[0]) => {
  const model = new SheetModel(room.doc)
  act(() => void model.structure(ops))
  model.destroy()
}

describe("sheet comments", () => {
  test("a marker on a frozen row or column is drawn inside that pane, not in the scrolling body", async () => {
    const { room } = mount("edit", (r) => [cellThread(r, 0, 3, "top"), cellThread(r, 5, 0, "left"), cellThread(r, 0, 0, "corner"), cellThread(r, 6, 4, "body")])
    const model = new SheetModel(room.doc)
    act(() => model.setFreeze(model.wb.tabs[model.wb.tabOrder[0]!]!, { rows: 1, cols: 1 }))
    model.destroy()
    await waitFor(() => expect(document.querySelectorAll("[data-sheet-hook=mark]").length).toBe(4))
    const homes = Object.fromEntries([...document.querySelectorAll<HTMLElement>("[data-sheet-hook=mark]")].map((el) => [el.getAttribute("aria-label"), el.closest("[data-pane]")?.getAttribute("data-pane") ?? "body"]))
    expect(homes).toEqual({ "Comment on D1": "rows", "Comment on A6": "cols", "Comment on A1": "corner", "Comment on E7": "body" })
  })

  test("an open thread draws a marker on its cell, a resolved one none, and the marker follows an insert above", async () => {
    const { room } = mount("edit", (r) => [cellThread(r, 3, 1), { ...cellThread(r, 5, 1, "t2"), status: "resolved" }])
    await waitFor(() => expect(marks()).toEqual([["Comment on B4", "84px"]]))
    structure(room, [{ op: "insert_rows", tab: "Sheet1", at: 1, count: 2 }])
    await waitFor(() => expect(marks()).toEqual([["Comment on B6", "140px"]]))
    expect(setOrphaned).not.toHaveBeenCalled()
  })

  test("clicking a marker opens the thread in the panel host", async () => {
    mount("edit", (r) => [cellThread(r, 0, 0)])
    fireEvent.click(await screen.findByLabelText("Comment on A1"))
    expect(seen?.active).toBe("t1")
    expect(seen?.panelOpen).toBe(true)
  })

  test("a deleted row is told to the engine once; a marker is not drawn for it", async () => {
    const { room } = mount("edit", (r) => [cellThread(r, 3, 1)])
    await waitFor(() => expect(marks().length).toBe(1))
    structure(room, [{ op: "delete_rows", tab: "Sheet1", at: 4, count: 1 }])
    await waitFor(() => expect(setOrphaned).toHaveBeenCalledWith("s1", "t1", true))
    expect(marks()).toEqual([])
    structure(room, [{ op: "insert_rows", tab: "Sheet1", at: 1, count: 1 }])
    expect(setOrphaned).toHaveBeenCalledTimes(1)
  })

  test("a commenter on a read-only grid starts a thread on the selected cell with Mod+Alt+M and from the menu", async () => {
    mount("comment", (r) => [cellThread(r, 3, 1)])
    await screen.findByLabelText("Comment on B4")
    const grid = screen.getAllByRole("grid")[0]!
    fireEvent.keyDown(grid, { key: "ArrowDown" })
    fireEvent.keyDown(window, { code: "KeyM", key: "µ", altKey: true, metaKey: true })
    await waitFor(() => expect(seen?.draft).toMatchObject({ kind: "sheet", v: 1 }))
    expect(seen?.draft && "row" in seen.draft).toBe(true)
    act(() => seen?.cancelDraft())
    fireEvent.contextMenu(document.querySelector("[data-part=scroller]")!, { clientX: 100, clientY: 100 })
    const item = await screen.findByRole("menuitem", { name: /Comment/ })
    expect((item as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(item)
    await waitFor(() => expect(seen?.draft).toMatchObject({ kind: "sheet" }))
  })

  test("a viewer without comment access gets a disabled menu entry and no draft", async () => {
    mount("edit", () => [])
    cleanup()
    const [room] = testRooms(1)
    writeWorkbook(room!.doc, createWorkbook({ rows: 10, cols: 6 }), "seed")
    const artifact = { ...artifactOf("sheet"), id: "s1", access: "view" as const }
    render(<CommentsProvider artifact={artifact} store={createCommentStore({ list: async () => [] } as never, undefined, { retryMs: 1e9 })}><Probe /><MenuHost menus={SheetModule.menus} readOnly>{(onMenu) => <SheetEditor artifact={artifact} room={room!} readOnly onSelection={vi.fn()} onMenu={onMenu} />}</MenuHost></CommentsProvider>)
    await screen.findByRole("grid")
    fireEvent.keyDown(window, { code: "KeyM", key: "µ", altKey: true, metaKey: true })
    expect(seen?.draft).toBeNull()
    fireEvent.contextMenu(document.querySelector("[data-part=scroller]")!, { clientX: 100, clientY: 100 })
    expect(((await screen.findByRole("menuitem", { name: /Comment/ })) as HTMLButtonElement).disabled).toBe(true)
  })
})
