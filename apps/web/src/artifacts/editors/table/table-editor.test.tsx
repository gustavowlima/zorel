// The table editor module against in-memory rooms: the module contract, the grid and its keys, editing, the select editor,
// sorting through the field panel, undo, a second client, and the read-only mode. jsdom has no layout; rows render plainly
// (a table under the windowing threshold), so cells are found by their ids.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { starterTable, type Table } from "@zorel/table-core"
import { readTable, writeTable } from "@zorel/table-core/yjs"
import { createCommentStore } from "@zorel/client"
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest"
import { type CommentsHost, CommentsProvider, useCommentsHost } from "../../comments/use-comments"
import { MenuHost } from "../../shell/menu-host"
import type { LiveRoom } from "../../shell/types"
import { artifactOf, editorModuleContract } from "../editor-module.contract"
import { testRooms } from "../test-room"
import { TableDiff, tableOf } from "./diff"
import { TableEditor } from "./editor"
import TableModule from "./index"
import { addRecord } from "./edits"

editorModuleContract("table", () => import("./index"), "table", ["field", "record"])

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} })
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(cleanup)

const gen = (() => { let n = 0; return () => `t${++n}` })()
const seed = (rooms: LiveRoom[], records: Array<Record<string, string | boolean>> = [], mutate?: (t: Table) => void) => {
  let t = starterTable(gen)
  t.fields.push({ id: "chk", name: "Done", type: "checkbox" })
  for (const r of records) t = addRecord(t, "person:seed", r).table
  mutate?.(t)
  writeTable(rooms[0]!.doc, t, "seed")
  return t
}
const mount = (room: LiveRoom, readOnly = false) =>
  render(<MenuHost menus={TableModule.menus} readOnly={readOnly}>{(onMenu) => <TableEditor artifact={artifactOf("table")} room={room} readOnly={readOnly} onSelection={vi.fn()} onMenu={onMenu} />}</MenuHost>)
const gridEl = () => screen.getByRole("grid")
const cells = (row: number) => within(gridEl().querySelectorAll<HTMLElement>("[role=row]")[row + 1]!).getAllByRole("gridcell")
const key = (k: string, init: object = {}) => fireEvent.keyDown(gridEl(), { key: k, ...init })
const click = (el: Element) => fireEvent.pointerDown(el, { button: 0 })
const stateOf = (room: LiveRoom) => readTable(room.doc)

describe("table editor", () => {
  test("shows the header, the records and the view tab", async () => {
    const rooms = testRooms(1)
    seed(rooms, [{ Title: "Write the spec" }])
    mount(rooms[0]!)
    expect(await screen.findByRole("grid")).toBeTruthy()
    expect(screen.getByRole("columnheader", { name: /Title/ })).toBeTruthy()
    expect(screen.getByRole("tab", { name: "Table" })).toBeTruthy()
    expect(screen.getByText("Write the spec")).toBeTruthy()
  })

  test("an empty table says so and offers a new record; the button adds one and opens its first cell", async () => {
    const rooms = testRooms(1)
    seed(rooms)
    mount(rooms[0]!)
    expect(await screen.findByText("No records yet")).toBeTruthy()
    fireEvent.click(screen.getAllByRole("button", { name: "New record" })[0]!)
    await waitFor(() => expect(stateOf(rooms[0]!).records).toHaveLength(1))
    const editor = await screen.findByRole("textbox", { name: "Title" })
    expect(document.activeElement).toBe(editor)
  })

  test("typing on a selected cell edits it; Enter commits and moves down; Escape cancels", async () => {
    const rooms = testRooms(1)
    const t = seed(rooms, [{}, {}])
    const title = t.fields[0]!.id
    mount(rooms[0]!)
    await screen.findByRole("grid")
    click(cells(0)[0]!)
    key("h")
    const input = await screen.findByRole("textbox", { name: "Title" })
    expect((input as HTMLTextAreaElement).value).toBe("h")
    fireEvent.change(input, { target: { value: "hello" } })
    fireEvent.keyDown(input, { key: "Enter" })
    await waitFor(() => expect(stateOf(rooms[0]!).records[0]!.cells[title]).toBe("hello"))
    expect(gridEl().getAttribute("aria-activedescendant")).toContain(stateOf(rooms[0]!).records[1]!.id)
    key("x")
    fireEvent.keyDown(await screen.findByRole("textbox", { name: "Title" }), { key: "Escape" })
    expect(stateOf(rooms[0]!).records[1]!.cells[title]).toBeUndefined()
  })

  test("arrows move the selection, Space flips a checkbox, Delete clears", async () => {
    const rooms = testRooms(1)
    const t = seed(rooms, [{ Title: "a" }])
    mount(rooms[0]!)
    await screen.findByRole("grid")
    click(cells(0)[0]!)
    key("ArrowRight")
    key("ArrowRight")
    expect(cells(0)[2]!.getAttribute("aria-selected")).toBe("true")
    key("ArrowRight")
    key(" ")
    await waitFor(() => expect(stateOf(rooms[0]!).records[0]!.cells.chk).toBe(true))
    key(" ")
    await waitFor(() => expect(stateOf(rooms[0]!).records[0]!.cells.chk).toBe(false))
    key("ArrowLeft"); key("ArrowLeft"); key("ArrowLeft")
    key("Delete")
    await waitFor(() => expect(stateOf(rooms[0]!).records[0]!.cells[t.fields[0]!.id]).toBeUndefined())
  })

  test("a select cell: Enter opens the options, typing creates one inline, and it is picked in one step", async () => {
    const rooms = testRooms(1)
    const t = seed(rooms, [{}])
    const status = t.fields[1]!
    mount(rooms[0]!)
    await screen.findByRole("grid")
    click(cells(0)[1]!)
    key("Enter")
    const search = await screen.findByRole("combobox", { name: "Search or create an option" })
    fireEvent.change(search, { target: { value: "Blocked" } })
    fireEvent.keyDown(search, { key: "Enter" })
    await waitFor(() => {
      const s = stateOf(rooms[0]!)
      const option = s.fields[1]!.options!.find((o) => o.label === "Blocked")
      expect(option).toBeTruthy()
      expect(s.records[0]!.cells[status.id]).toBe(option!.id)
    })
  })

  test("picking an existing option stores its id", async () => {
    const rooms = testRooms(1)
    const t = seed(rooms, [{}])
    mount(rooms[0]!)
    await screen.findByRole("grid")
    click(cells(0)[1]!)
    key("Enter")
    fireEvent.click(await screen.findByRole("button", { name: "Done" }))
    const done = t.fields[1]!.options!.find((o) => o.label === "Done")!
    await waitFor(() => expect(stateOf(rooms[0]!).records[0]!.cells[t.fields[1]!.id]).toBe(done.id))
  })

  test("sorting from the field panel is saved in the view and undo takes it back", async () => {
    const rooms = testRooms(1)
    const t = seed(rooms, [{ Title: "b" }, { Title: "a" }])
    mount(rooms[0]!)
    fireEvent.click(await screen.findByRole("button", { name: "Field Title" }))
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sort ascending" }))
    await waitFor(() => expect(stateOf(rooms[0]!).views[0]!.sort).toEqual([{ field: t.fields[0]!.id, dir: "asc" }]))
    expect(cells(0)[0]!.textContent).toBe("a")
    expect(screen.getByText("Sorted by Title")).toBeTruthy()
    click(cells(0)[0]!)
    key("z", { ctrlKey: true })
    await waitFor(() => expect(stateOf(rooms[0]!).views[0]!.sort).toEqual([]))
  })

  test("search filters the rows and says when nothing matches", async () => {
    const rooms = testRooms(1)
    seed(rooms, [{ Title: "apples" }, { Title: "pears" }])
    mount(rooms[0]!)
    fireEvent.click(await screen.findByRole("button", { name: "Search" }))
    const box = await screen.findByRole("searchbox", { name: "Search records" })
    fireEvent.change(box, { target: { value: "pea" } })
    expect(screen.queryByText("apples")).toBeNull()
    expect(screen.getByText("pears")).toBeTruthy()
    fireEvent.change(box, { target: { value: "zzz" } })
    expect(await screen.findByText("No record matches “zzz”")).toBeTruthy()
  })

  test("the row menu deletes a record", async () => {
    const rooms = testRooms(1)
    seed(rooms, [{ Title: "a" }, { Title: "b" }])
    mount(rooms[0]!)
    await screen.findByRole("grid")
    fireEvent.contextMenu(gridEl().querySelectorAll("[role=row]")[1]!)
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete record" }))
    await waitFor(() => expect(stateOf(rooms[0]!).records).toHaveLength(1))
  })

  test("a second client sees the edit live, and presence puts its cell on ours", async () => {
    const rooms = testRooms(2)
    const t = seed(rooms, [{ Title: "shared" }])
    mount(rooms[1]!)
    await screen.findByText("shared")
    const r = stateOf(rooms[0]!).records[0]!
    act(() => {
      const [mine] = [...rooms[0]!.awareness.states()]
      rooms[0]!.awareness.setLocal({ ...mine![1], selection: { record: r.id, field: t.fields[0]!.id } })
    })
    await waitFor(() => expect(cells(0)[0]!.hasAttribute("data-remote")).toBe(true))
    expect(cells(0)[0]!.getAttribute("title")).toContain("Person")
  })

  test("a table with a field of an unknown type opens read-only with the notice", async () => {
    const rooms = testRooms(1)
    seed(rooms, [{ Title: "a" }], (t) => t.fields.push({ id: "x", name: "Rating", type: "rating" }))
    mount(rooms[0]!)
    expect(await screen.findByText(/cannot read \(Rating \(rating\)\)/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "New record" })).toBeNull()
    click(cells(0)[0]!)
    key("a")
    expect(screen.queryByRole("textbox", { name: "Title" })).toBeNull()
  })

  test("read-only: no new record, no add field, no editing", async () => {
    const rooms = testRooms(1)
    seed(rooms, [{ Title: "a" }])
    mount(rooms[0]!, true)
    await screen.findByRole("grid")
    expect(screen.queryByRole("button", { name: "New record" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Add field" })).toBeNull()
    click(cells(0)[0]!)
    key("Enter")
    key("a")
    expect(screen.queryByRole("textbox", { name: "Title" })).toBeNull()
  })
})

describe("table diff", () => {
  const snap = (n: number, table: Table) => ({ n, bytes: new TextEncoder().encode(JSON.stringify({ format: "zorel-table", version: 1, fields: table.fields, views: table.views, records: table.records })), contentType: "application/json" })
  test("reads saved versions and lists what changed", () => {
    const a = addRecord(starterTable(gen), "p", {}).table
    const b = structuredClone(a)
    b.records[0]!.cells[a.fields[0]!.id] = "Changed"
    expect(tableOf(snap(1, a).bytes)).toBeTruthy()
    render(<TableDiff from={snap(1, a)} to={snap(2, b)} />)
    expect(screen.getByText("Changed")).toBeTruthy()
  })
  test("garbage is reported, not thrown", () => {
    render(<TableDiff from={{ n: 1, bytes: new TextEncoder().encode("nope"), contentType: "text/plain" }} to={snap(2, starterTable(gen))} />)
    expect(screen.getByText("This version can't be compared.")).toBeTruthy()
  })
})

let host: CommentsHost
function CommentsProbe() {
  host = useCommentsHost()!
  return null
}

describe("table comments", () => {
  const threadOf = (id: string, anchor: object, over: object = {}) => ({ id, artifact: "t1", anchor: { kind: "table", v: 1, ...anchor }, author: { kind: "person", id: "p1" }, status: "open", orphaned: false, createdAt: 1, lastAt: 1, rev: 1, count: 1, comments: [], ...over }) as never
  const mountWith = (room: LiveRoom, threads: unknown[], access = "edit") => {
    const store = createCommentStore({ list: async () => threads, start: vi.fn(), reply: vi.fn(), resolve: vi.fn(), reopen: vi.fn(), edit: vi.fn(), remove: vi.fn() } as never, undefined, { retryMs: 1e9, coalesceMs: 0 })
    return render(
      <CommentsProvider artifact={{ ...artifactOf("table"), access }} store={store}>
        <CommentsProbe />
        <MenuHost menus={TableModule.menus} readOnly={access !== "edit"}>{(onMenu) => <TableEditor artifact={artifactOf("table")} room={room} readOnly={access !== "edit"} onSelection={vi.fn()} onMenu={onMenu} />}</MenuHost>
      </CommentsProvider>
    )
  }

  test("a marker per commented record and cell; a click opens the thread; resolved ones draw none", async () => {
    const rooms = testRooms(1)
    const t = seed(rooms, [{ Title: "A" }, { Title: "B" }])
    const [r1, r2] = t.records
    const f = t.fields[0]!.id
    mountWith(rooms[0]!, [threadOf("x", { record: r1!.id }), threadOf("y", { record: r2!.id, field: f }), threadOf("z", { record: r2!.id }, { status: "resolved" })])
    await screen.findByRole("button", { name: "Open the comment on this record" })
    expect(screen.getAllByRole("button", { name: "Open the comment on this record" })).toHaveLength(1)
    fireEvent.click(screen.getByRole("button", { name: "Open the comment on this value" }))
    expect(host.active).toBe("y")
    expect(host.panelOpen).toBe(true)
  })

  test("the selected cell is the anchor of the shortcut and a gone record or field is reported as orphaned only for the table's own ids", async () => {
    const rooms = testRooms(1)
    const t = seed(rooms, [{ Title: "A" }])
    mountWith(rooms[0]!, [threadOf("gone", { record: "nope" }), threadOf("ok", { record: t.records[0]!.id })])
    await screen.findByRole("grid")
    click(cells(0)[0]!)
    expect(host.editor()?.selection?.()).toMatchObject({ kind: "table", record: t.records[0]!.id, field: t.fields[0]!.id, quote: "Title: A" })
    await waitFor(() => expect(host.isOrphan(host.snapshot.all.find((x) => x.id === "gone")!)).toBe(true))
    expect(host.isOrphan(host.snapshot.all.find((x) => x.id === "ok")!)).toBe(false)
  })

  test("a record the view filter hides is flagged as hidden, not orphaned; clearing the filter lets go-to reach it", async () => {
    const rooms = testRooms(1)
    let hiddenId = ""
    const t = seed(rooms, [{ Title: "A" }, { Title: "B" }], (x) => { x.views[0]!.filter = [{ field: x.fields[0]!.id, op: "contains", value: "A" }] })
    hiddenId = t.records[1]!.id
    mountWith(rooms[0]!, [threadOf("h", { record: hiddenId })])
    await screen.findByRole("grid")
    await waitFor(() => expect(host.snapshot.all).toHaveLength(1))
    const thread = host.snapshot.all[0]!
    expect(host.isOrphan(thread)).toBe(false)
    const note = host.editor()?.hidden?.(thread)
    expect(note?.reveal).toBeTypeOf("function")
    expect(host.editor()?.locate?.(thread)).toBe(false)
    act(() => note!.reveal!())
    await waitFor(() => expect(stateOf(rooms[0]!).views[0]!.filter).toEqual([]))
    await waitFor(() => expect(host.editor()?.hidden?.(thread)).toBeUndefined())
    expect(host.editor()?.locate?.(thread)).toBe(true)
  })

  test("a read-only person gets the note without the clear action", async () => {
    const rooms = testRooms(1)
    const t = seed(rooms, [{ Title: "A" }, { Title: "B" }], (x) => { x.views[0]!.filter = [{ field: x.fields[0]!.id, op: "contains", value: "A" }] })
    mountWith(rooms[0]!, [threadOf("h", { record: t.records[1]!.id })], "comment")
    await screen.findByRole("grid")
    await waitFor(() => expect(host.snapshot.all).toHaveLength(1))
    expect(host.editor()?.hidden?.(host.snapshot.all[0]!)).toEqual({ reveal: undefined })
  })

  test("a comment-level person on a read-only grid can comment through the gutter and the menu", async () => {
    const rooms = testRooms(1)
    const t = seed(rooms, [{ Title: "A" }])
    mountWith(rooms[0]!, [], "comment")
    await screen.findByRole("grid")
    fireEvent.click(screen.getByRole("button", { name: "Comment on record" }))
    expect(host.draft).toMatchObject({ kind: "table", record: t.records[0]!.id })
    expect(host.draft).not.toHaveProperty("field")
  })
})
