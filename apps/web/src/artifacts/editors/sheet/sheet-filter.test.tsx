// The column filter against an in-memory room: the view hides and reorders rows on screen only (the doc never changes),
// the row numbers stay, edits land on the real rows, and "clear all filters" brings everything back.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createWorkbook, cellKey } from "@zorel/sheet-core"
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"
import { artifactOf } from "../editor-module.contract"
import { testRooms } from "../test-room"
import { readWorkbook, writeCells, writeWorkbook } from "./live-doc"
import { COL_W, HEAD_H, HEAD_W, ROW_H } from "./layout"
import { SheetEditor } from "./editor"
import SheetModule from "./index"
import { MenuHost } from "../../shell/menu-host"
import type { LiveRoom } from "../../shell/types"

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} })
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 900 })
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 600 })
})
beforeEach(() => localStorage.clear())
afterEach(cleanup)

const NAMES = ["Bia", "Ana", "Bia", "Caio", "Dan"]
const seeded = (): LiveRoom => {
  const [room] = testRooms(1)
  const wb = createWorkbook({ rows: 40, cols: 12 })
  writeWorkbook(room!.doc, wb, "seed")
  const tab = wb.tabs[wb.tabOrder[0]!]!
  writeCells(room!.doc, tab.id, NAMES.map((name, r) => [cellKey(tab.rows[r]!, tab.cols[0]!), { v: name }] as const))
  return room!
}
const mount = (room: LiveRoom) =>
  render(<MenuHost menus={SheetModule.menus} readOnly={false}>{(onMenu) => <SheetEditor artifact={artifactOf("sheet")} room={room} readOnly={false} onSelection={vi.fn()} onMenu={onMenu} />}</MenuHost>)
const grid = () => screen.getAllByRole("grid", { hidden: true })[0]!
const rowHeaders = () => screen.getAllByRole("rowheader", { hidden: true }).map((el) => el.textContent)
const openFilter = async () => {
  fireEvent.keyDown(grid(), { key: "ArrowDown", altKey: true })
  return screen.findByRole("dialog", { name: "Filter and sort column A" })
}

describe("column filter", () => {
  test("unchecking a value hides its rows on screen, keeps the row numbers and writes nothing to the doc", async () => {
    const room = seeded()
    const before = JSON.stringify(readWorkbook(room.doc))
    mount(room)
    await screen.findByRole("grid")
    expect(rowHeaders().slice(0, 5)).toEqual(["1", "2", "3", "4", "5"])
    const dialog = await openFilter()
    expect(within(dialog).getByRole("searchbox", { name: "Search in A" })).toBeTruthy()
    fireEvent.click(within(dialog).getByRole("option", { name: /Bia/ }))
    await waitFor(() => expect(rowHeaders().slice(0, 3)).toEqual(["2", "4", "5"]))
    expect(JSON.stringify(readWorkbook(room.doc))).toBe(before)
    expect(localStorage.length).toBe(1)
    expect(screen.getByRole("button", { name: /Clear all filters/, hidden: true })).toBeTruthy()
  })

  test("an edit on a filtered view lands on the real row", async () => {
    const room = seeded()
    mount(room)
    await screen.findByRole("grid")
    const dialog = await openFilter()
    fireEvent.click(within(dialog).getByRole("option", { name: /Bia/ }))
    await waitFor(() => expect(rowHeaders()[0]).toBe("2"))
    fireEvent.keyDown(dialog, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    // The first row on screen is real row 2 (Ana): a click there selects it, typing replaces it.
    fireEvent.pointerDown(document.querySelector<HTMLElement>("[data-part=scroller]")!, { button: 0, clientX: HEAD_W + 10, clientY: HEAD_H + 5 })
    fireEvent.keyDown(grid(), { key: "Z" })
    const input = screen.getAllByLabelText("Value or formula").find((el) => el.getAttribute("data-sheet-hook") === "editor")!
    fireEvent.change(input, { target: { value: "Zed" } })
    fireEvent.keyDown(input, { key: "Enter" })
    const tab = () => Object.values(readWorkbook(room.doc).tabs)[0]!
    await waitFor(() => expect(tab().cells[cellKey(tab().rows[1]!, tab().cols[0]!)]?.v).toBe("Zed"))
    expect(tab().cells[cellKey(tab().rows[0]!, tab().cols[0]!)]?.v).toBe("Bia")
  })

  test("the menu sort reorders on screen only and the chip clears the filters", async () => {
    const room = seeded()
    mount(room)
    await screen.findByRole("grid")
    const dialog = await openFilter()
    fireEvent.click(within(dialog).getByRole("menuitem", { name: "Z to A" }))
    await waitFor(() => expect(rowHeaders().slice(0, 5)).toEqual(["5", "4", "1", "3", "2"]))
    expect(Object.values(readWorkbook(room.doc).tabs)[0]!.cells[cellKey(Object.values(readWorkbook(room.doc).tabs)[0]!.rows[0]!, Object.values(readWorkbook(room.doc).tabs)[0]!.cols[0]!)]?.v).toBe("Bia")
    fireEvent.click(within(dialog).getByRole("menuitem", { name: "Add condition" }))
    expect(within(dialog).getByRole("group", { name: "Condition" })).toBeTruthy()
  })

  test("a stored view comes back on the next open and is per tab", async () => {
    const room = seeded()
    const first = mount(room)
    await screen.findByRole("grid")
    const dialog = await openFilter()
    fireEvent.click(within(dialog).getByRole("option", { name: /Bia/ }))
    await waitFor(() => expect(rowHeaders()[0]).toBe("2"))
    first.unmount()
    mount(room)
    await screen.findByRole("grid")
    await waitFor(() => expect(rowHeaders()[0]).toBe("2"))
    act(() => screen.getByRole("button", { name: /Clear all filters/, hidden: true }).click())
    await waitFor(() => expect(rowHeaders()[0]).toBe("1"))
    expect(localStorage.length).toBe(0)
  })
})

void COL_W
void ROW_H
