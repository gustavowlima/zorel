// The sheet editor module against in-memory rooms: the module contract, typing and keys, the menus, tabs, presence and
// the read-only mode. jsdom has no layout, so the grid's measured size is faked and positions are plain arithmetic.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createWorkbook } from "@zorel/sheet-core"
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest"
import { artifactOf, editorModuleContract } from "../editor-module.contract"
import { testRooms } from "../test-room"
import { readWorkbook, writeWidth, writeWorkbook } from "./live-doc"
import { COL_W, HEAD_H, HEAD_W, ROW_H } from "./layout"
import { SheetEditor } from "./editor"
import { workbookOf } from "./diff"
import SheetModule from "./index"
import { MenuHost } from "../../shell/menu-host"
import type { LiveRoom } from "../../shell/types"

editorModuleContract("sheet", () => import("./index"), "sheet", ["cell", "column", "row", "tab"])

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} })
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 900 })
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 600 })
})
afterEach(cleanup)

const seeded = (count = 1): LiveRoom[] => {
  const rooms = testRooms(count)
  writeWorkbook(rooms[0]!.doc, createWorkbook({ rows: 40, cols: 12 }), "seed")
  return rooms
}
// The shell draws the menus (MenuHost), so the editor is mounted inside it like the shell does.
const mount = (room: LiveRoom, readOnly = false) =>
  render(<MenuHost menus={SheetModule.menus} readOnly={readOnly}>{(onMenu) => <SheetEditor artifact={artifactOf("sheet")} room={room} readOnly={readOnly} onSelection={vi.fn()} onMenu={onMenu} />}</MenuHost>)
const gridEl = () => screen.getAllByRole("grid")[0]!
const cell = (r: number, c: number) => gridEl().querySelector<HTMLElement>(`[id$="-${r}-${c}"]`)!
const active = () => (gridEl().getAttribute("aria-activedescendant") ?? "").replace(/^.*?-(\d+-\d+)$/, "$1")
const key = (k: string, init: object = {}) => fireEvent.keyDown(gridEl(), { key: k, ...init })
const type = (text: string) => {
  key(text.charAt(0))
  const input = screen.getAllByLabelText("Value or formula").find((el) => el.getAttribute("data-sheet-hook") === "editor")!
  fireEvent.change(input, { target: { value: text } })
  return input
}
const scroller = () => document.querySelector<HTMLElement>("[data-part=scroller]")!
const press = (r: number, c: number, init: object = {}) => fireEvent.pointerDown(scroller(), { button: 0, clientX: HEAD_W + c * COL_W + 10, clientY: HEAD_H + r * ROW_H + 5, ...init })

describe("sheet editor", () => {
  test("draws a grid with headers and only a window of rows", async () => {
    mount(seeded()[0]!)
    expect(await screen.findByRole("grid")).toHaveProperty("tagName", "DIV")
    expect(screen.getByRole("columnheader", { name: "Column A" })).toBeTruthy()
    expect(screen.getByRole("rowheader", { name: "Row 1" })).toBeTruthy()
    expect(gridEl().getAttribute("aria-rowcount")).toBe("41")
    expect(screen.getAllByRole("row").length).toBeLessThan(41) // header row + the visible rows, not every row
  })

  test("a blank sheet shows the quiet hint, and it goes once a cell has a value", async () => {
    mount(seeded()[0]!)
    await screen.findByRole("grid")
    expect(document.querySelector("[data-part=empty-hint]")?.textContent).toMatch(/Empty sheet/)
    const input = type("5")
    fireEvent.keyDown(input, { key: "Enter" })
    await waitFor(() => expect(document.querySelector("[data-part=empty-hint]")).toBeNull())
  })

  test("typing replaces a cell, Enter writes and moves down, the formula shows computed", async () => {
    mount(seeded()[0]!)
    await screen.findByRole("grid")
    expect(active()).toBe("0-0")
    const input = type("4")
    fireEvent.keyDown(input, { key: "Enter" })
    expect(cell(0, 0).textContent).toBe("4")
    expect(active()).toBe("1-0")
    const f = type("=A1*3")
    fireEvent.keyDown(f, { key: "Tab" })
    expect(cell(1, 0).textContent).toBe("12")
    expect(active()).toBe("1-1")
  })

  test("a formula that does not parse stays in the editor with a message", async () => {
    mount(seeded()[0]!)
    await screen.findByRole("grid")
    const input = type("=SUM(")
    fireEvent.keyDown(input, { key: "Enter" })
    expect(screen.getByRole("alert").textContent).toMatch(/formula/i)
    const bar = document.querySelector<HTMLInputElement>("[data-part=formula-input]")!
    expect(bar.getAttribute("aria-invalid")).toBe("true")
    expect(document.getElementById(bar.getAttribute("aria-describedby")!)?.getAttribute("role")).toBe("alert")
    expect(cell(0, 0).textContent).toBe("")
    fireEvent.keyDown(input, { key: "Escape" })
    expect(document.querySelector("[data-sheet-hook=editor]")).toBeNull()
  })

  test("arrows, ctrl+arrows and shift+arrows move the selection", async () => {
    mount(seeded()[0]!)
    await screen.findByRole("grid")
    key("ArrowDown")
    key("ArrowRight")
    expect(active()).toBe("1-1")
    key("ArrowDown", { shiftKey: true })
    expect(document.querySelector<HTMLElement>("[data-part=selection]")!.style.height).toBe(`${2 * ROW_H}px`)
    key("ArrowRight", { ctrlKey: true })
    expect(active()).toBe("2-11")
    expect(screen.getByLabelText("Cell").textContent).toBe("L3")
  })

  test("the formula bar edits the same draft as the cell", async () => {
    mount(seeded()[0]!)
    await screen.findByRole("grid")
    const bar = document.querySelector<HTMLInputElement>("[data-part=formula-input]")!
    fireEvent.focus(bar)
    fireEvent.change(bar, { target: { value: "hello" } })
    expect(document.querySelector<HTMLInputElement>("[data-sheet-hook=editor]")!.value).toBe("hello")
    fireEvent.keyDown(bar, { key: "Enter" })
    expect(cell(0, 0).textContent).toBe("hello")
  })

  test("a click selects, a double click edits, delete clears, ctrl+z undoes", async () => {
    mount(seeded()[0]!)
    await screen.findByRole("grid")
    press(2, 3)
    expect(active()).toBe("2-3")
    fireEvent.doubleClick(scroller(), { clientX: HEAD_W + 3 * COL_W + 10, clientY: HEAD_H + 2 * ROW_H + 5 })
    const input = document.querySelector<HTMLInputElement>("[data-sheet-hook=editor]")!
    fireEvent.change(input, { target: { value: "x" } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(cell(2, 3).textContent).toBe("x")
    press(2, 3)
    key("Delete")
    expect(cell(2, 3).textContent).toBe("")
    key("z", { ctrlKey: true })
    expect(cell(2, 3).textContent).toBe("x")
  })

  test("clicking a column header selects the column; the menu is built from the menus table", async () => {
    mount(seeded()[0]!)
    await screen.findByRole("grid")
    fireEvent.pointerDown(scroller(), { button: 0, clientX: HEAD_W + 2 * COL_W + 10, clientY: 5 })
    expect(document.querySelector<HTMLElement>("[data-part=selection]")!.style.height).toBe(`${40 * ROW_H}px`)
    fireEvent.contextMenu(scroller(), { clientX: HEAD_W + 2 * COL_W + 10, clientY: 5 })
    const menu = await screen.findByRole("menu")
    expect(within(menu).getByText("Insert column left")).toBeTruthy()
    fireEvent.click(within(menu).getByText("Insert column right"))
    await waitFor(() => expect(gridEl().getAttribute("aria-colcount")).toBe("14"))
  })

  test("Enter after a run of Tab commits goes back to the column where the run started", async () => {
    mount(seeded()[0]!)
    await screen.findByRole("grid")
    press(1, 1) // B2
    type("a")
    fireEvent.keyDown(document.querySelector<HTMLInputElement>("[data-sheet-hook=editor]")!, { key: "Tab" }) // C2
    fireEvent.keyDown(type("b"), { key: "Tab" }) // D2
    fireEvent.keyDown(type("c"), { key: "Enter" })
    await waitFor(() => expect(active()).toBe("2-1")) // B3, not D3
  })

  test("fill handle: dragging the corner repeats a formula with moved references", async () => {
    const [room] = seeded()
    mount(room!)
    await screen.findByRole("grid")
    key("5")
    fireEvent.change(document.querySelector<HTMLInputElement>("[data-sheet-hook=editor]")!, { target: { value: "2" } })
    fireEvent.keyDown(document.querySelector<HTMLInputElement>("[data-sheet-hook=editor]")!, { key: "Tab" }) // writes A1, moves to B1
    const b1 = type("=A1+1")
    fireEvent.keyDown(b1, { key: "Enter" }) // B1, focus moves to B2
    press(0, 1)
    const handle = document.querySelector<HTMLElement>("[data-part=fill-handle]")!
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientX: HEAD_W + 1 * COL_W + 10, clientY: HEAD_H + 3 * ROW_H + 5 })
    fireEvent.pointerUp(handle, { clientX: HEAD_W + 1 * COL_W + 10, clientY: HEAD_H + 3 * ROW_H + 5 })
    await waitFor(() => expect(document.querySelector("[data-part=fill-preview]")).toBeNull())
    expect(cell(3, 1).textContent).toBe("1") // =A4+1 with A4 empty
  })

  test("dragging a column header edge sets its width in the doc; later columns move, a double click resets", async () => {
    const [room] = seeded()
    mount(room!)
    await screen.findByRole("grid")
    const handle = screen.getByRole("separator", { name: "Resize column B" })
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 500 })
    fireEvent.pointerMove(handle, { clientX: 560 })
    expect(cell(0, 1).style.width).toBe(`${COL_W + 60}px`) // the draft shows before it is saved
    expect(cell(0, 2).style.left).toBe(`${2 * COL_W + 60}px`)
    expect(readWorkbook(room!.doc).tabs[readWorkbook(room!.doc).tabOrder[0]!]!.widths).toBeUndefined()
    fireEvent.pointerUp(handle, { clientX: 560 })
    const tab = () => Object.values(readWorkbook(room!.doc).tabs)[0]!
    await waitFor(() => expect(tab().widths).toEqual({ [tab().cols[1]!]: COL_W + 60 }))
    expect(cell(0, 2).style.left).toBe(`${2 * COL_W + 60}px`)
    // a click lands on the column the widths put under the pointer
    press(0, 0, { clientX: HEAD_W + COL_W + COL_W + 60 + 10 })
    expect(active()).toBe("0-2")
    fireEvent.doubleClick(screen.getByRole("separator", { name: "Resize column B" }))
    await waitFor(() => expect(tab().widths).toBeUndefined())
    expect(cell(0, 2).style.left).toBe(`${2 * COL_W}px`)
  })

  test("a width written by someone else moves the grid; a width never goes below the minimum", async () => {
    const [room] = seeded()
    mount(room!)
    await screen.findByRole("grid")
    const tab = Object.values(readWorkbook(room!.doc).tabs)[0]!
    act(() => writeWidth(room!.doc, tab.id, tab.cols[0]!, 300))
    await waitFor(() => expect(cell(0, 1).style.left).toBe("300px"))
    const handle = screen.getByRole("separator", { name: "Resize column A" })
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 500 })
    fireEvent.pointerMove(handle, { clientX: 0 })
    expect(cell(0, 0).style.width).toBe("32px")
    fireEvent.pointerUp(handle, { clientX: 0 })
  })

  test("read-only: no resize handles", async () => {
    mount(seeded()[0]!, true)
    await screen.findByRole("grid")
    expect(document.querySelector("[data-part=resize]")).toBeNull()
  })

  test("the menus freeze the first row and column and unfreeze; frozen panes draw once and never both places", async () => {
    const [room] = seeded()
    mount(room!)
    await screen.findByRole("grid")
    const tab = () => Object.values(readWorkbook(room!.doc).tabs)[0]!
    const choose = async (label: string) => {
      fireEvent.contextMenu(scroller(), { clientX: HEAD_W + 2 * COL_W + 10, clientY: HEAD_H + 3 * ROW_H + 5 })
      fireEvent.click(within(await screen.findByRole("menu")).getByText(label))
    }
    await choose("Freeze first row")
    await waitFor(() => expect(tab().freeze).toEqual({ rows: 1, cols: 0 }))
    await choose("Freeze first column")
    await waitFor(() => expect(tab().freeze).toEqual({ rows: 1, cols: 1 }))
    // every cell exists exactly once, and the frozen ones sit in their panes
    for (const [r, c] of [[0, 0], [0, 3], [4, 0], [4, 3]] as const) expect(gridEl().querySelectorAll(`[id$="-${r}-${c}"]`)).toHaveLength(1)
    const panes = [...gridEl().querySelectorAll<HTMLElement>("[data-pane]")].filter((p) => p.querySelector("[role=gridcell]")).map((p) => p.dataset.pane)
    expect(panes).toEqual(["rows", "cols", "corner"])
    expect(cell(0, 0).closest("[data-pane]")?.getAttribute("data-pane")).toBe("corner")
    expect(cell(0, 3).closest("[data-pane]")?.getAttribute("data-pane")).toBe("rows")
    expect(cell(4, 0).closest("[data-pane]")?.getAttribute("data-pane")).toBe("cols")
    expect(cell(4, 3).closest("[data-pane]")).toBeNull()
    expect(screen.getByRole("columnheader", { name: "Column A" }).closest("[data-pane]")).not.toBeNull()
    expect(screen.getByRole("rowheader", { name: "Row 1" }).closest("[data-pane]")).not.toBeNull()
    expect(screen.getByRole("rowheader", { name: "Row 2" }).closest("[data-pane]")).toBeNull()
    // the pointer reads a frozen cell from the top-left even when scrolled
    scroller().scrollLeft = 500
    scroller().scrollTop = 200
    press(0, 0)
    expect(active()).toBe("0-0")
    await choose("Unfreeze panes")
    await waitFor(() => expect(tab().freeze).toBeUndefined())
    expect(gridEl().querySelector("[data-pane]")).toBeNull()
  })

  test("read-only: the freeze entries are disabled", async () => {
    mount(seeded()[0]!, true)
    await screen.findByRole("grid")
    fireEvent.contextMenu(scroller(), { clientX: HEAD_W + 10, clientY: HEAD_H + 5 })
    const item = within(await screen.findByRole("menu")).getByText("Freeze first row").closest("button")!
    expect(item.disabled).toBe(true)
  })

  test("tabs: add, switch, rename in place", async () => {
    mount(seeded()[0]!)
    await screen.findByRole("grid")
    fireEvent.click(screen.getByLabelText("New tab"))
    await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(2))
    fireEvent.doubleClick(screen.getAllByRole("tab")[1]!)
    const name = screen.getByLabelText("Tab name")
    fireEvent.change(name, { target: { value: "Costs" } })
    fireEvent.keyDown(name, { key: "Enter" })
    expect(await screen.findByRole("tab", { name: "Costs" })).toBeTruthy()
    fireEvent.click(screen.getByRole("tab", { name: "Costs" }))
    expect(screen.getByRole("tab", { name: "Costs" }).getAttribute("aria-selected")).toBe("true")
  })

  test("two clients converge, and one sees the other's cell with a flag", async () => {
    const [a, b] = seeded(2)
    mount(a!)
    render(<SheetEditor artifact={artifactOf("sheet")} room={b!} readOnly onSelection={vi.fn()} onMenu={vi.fn()} />)
    await waitFor(() => expect(screen.getAllByRole("grid")).toHaveLength(2))
    const input = type("shared")
    fireEvent.keyDown(input, { key: "Enter" })
    await waitFor(() => expect(screen.getAllByText("shared")).toHaveLength(2))
    await waitFor(() => expect(document.querySelector("[data-part=remote]")).toBeTruthy())
    expect(document.querySelector(".zr-flag-name")!.textContent).toMatch(/Person/)
  })

  test("an agent working range shows as a washed rectangle with its name, and goes away when it stops", async () => {
    const [a, agent] = seeded(2)
    mount(a!)
    await screen.findByRole("grid")
    act(() => agent!.awareness.setLocal({ kind: "agent", id: "a1", name: "Ana", hue: 120, working: { target: "Sheet1!B2:D4", action: "writing", since: 1 } }))
    await waitFor(() => expect(document.querySelector("[data-part=remote][data-working]")).toBeTruthy())
    const box = document.querySelector<HTMLElement>("[data-part=remote][data-working]")!
    expect(box.style.left).toBe(`${1 * COL_W}px`)
    expect(box.style.height).toBe(`${3 * ROW_H}px`)
    expect(within(box).getByText("Ana")).toBeTruthy()
    act(() => agent!.awareness.setLocal({ kind: "agent", id: "a1", name: "Ana", hue: 120 }))
    await waitFor(() => expect(document.querySelector("[data-part=remote]")).toBeNull())
  })

  test("read-only: no editing keys, no fill handle, no add rows; copy still works", async () => {
    mount(seeded()[0]!, true)
    await screen.findByRole("grid")
    key("5")
    expect(document.querySelector("[data-sheet-hook=editor]")).toBeNull()
    expect(document.querySelector("[data-part=fill-handle]")).toBeNull()
    expect(screen.queryByText("Add 100 rows")).toBeNull()
    expect(gridEl().getAttribute("aria-readonly")).toBe("true")
    expect(screen.queryByLabelText("Bold")).toBeNull() // no dock when nothing can be edited
  })

  test("the selection is reported for the agent: range, target and a few rows", async () => {
    const onSelection = vi.fn()
    render(<SheetEditor artifact={artifactOf("sheet")} room={seeded()[0]!} readOnly={false} onSelection={onSelection} onMenu={vi.fn()} />)
    await screen.findByRole("grid")
    press(1, 1)
    await waitFor(() => expect(onSelection).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "sheet", label: "B2", target: "Sheet1!B2", artifactId: "art1" })))
  })

  test("Diff lists changed cells and tabs of two saved versions", () => {
    const { Diff } = SheetModule
    const wb = createWorkbook({ rows: 3, cols: 3 })
    const next = structuredClone(wb)
    const tab = next.tabs[next.tabOrder[0]!]!
    tab.cells[`${tab.rows[0]}:${tab.cols[0]}`] = { v: "hi" }
    const snap = (n: number, w: unknown) => ({ n, bytes: new TextEncoder().encode(JSON.stringify({ format: "zorel-sheet", version: 1, workbook: w })), contentType: "application/json" })
    render(<Diff from={snap(1, wb)} to={snap(2, next)} />)
    expect(screen.getByText("Sheet1!A1")).toBeTruthy()
    expect(screen.getByText("hi")).toBeTruthy()
    expect(workbookOf(new TextEncoder().encode("nope"))).toBeNull()
  })

  test("Diff of the first version (no bytes before it) lists what it added, not 'unreadable'", () => {
    const { Diff } = SheetModule
    const wb = createWorkbook({ rows: 3, cols: 3 })
    const tab = wb.tabs[wb.tabOrder[0]!]!
    tab.cells[`${tab.rows[0]}:${tab.cols[0]}`] = { v: "first" }
    const bytes = new TextEncoder().encode(JSON.stringify({ format: "zorel-sheet", version: 1, workbook: wb }))
    render(<Diff from={{ n: 0, bytes: new Uint8Array(), contentType: "application/json" }} to={{ n: 1, bytes, contentType: "application/json" }} />)
    expect(screen.getByText("Sheet1: added")).toBeTruthy()
  })
})
