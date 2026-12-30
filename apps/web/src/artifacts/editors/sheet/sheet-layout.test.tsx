// What a person does to the shape of a sheet and to what its cells are, and pointing at cells while a formula is typed.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createWorkbook, parseStyle, type Tab } from "@zorel/sheet-core"
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest"
import { artifactOf } from "../editor-module.contract"
import { testRooms } from "../test-room"
import { MenuHost } from "../../shell/menu-host"
import type { LiveRoom } from "../../shell/types"
import { SheetEditor } from "./editor"
import SheetModule from "./index"
import { COL_W, HEAD_H, HEAD_W, ROW_H } from "./layout"
import { readWorkbook, writeCells, writeWorkbook } from "./live-doc"

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} })
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1000 })
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 600 })
})
afterEach(cleanup)

const mount = async (readOnly = false) => {
  const room: LiveRoom = testRooms(1)[0]!
  writeWorkbook(room.doc, createWorkbook({ rows: 40, cols: 12 }), "seed")
  const tab = (): Tab => Object.values(readWorkbook(room.doc).tabs)[0]!
  const t = tab()
  writeCells(room.doc, t.id, [1, 2, 3].map((n, i): [string, { v: number }] => [`${t.rows[i]}:${t.cols[0]}`, { v: n * 10 }]))
  render(<MenuHost menus={SheetModule.menus} readOnly={readOnly}>{(onMenu) => <SheetEditor artifact={artifactOf("sheet")} room={room} readOnly={readOnly} onSelection={vi.fn()} onMenu={onMenu} />}</MenuHost>)
  await screen.findByRole("grid")
  return { tab, at: (r: number, c: number) => tab().cells[`${tab().rows[r]}:${tab().cols[c]}`] }
}
const grid = () => screen.getAllByRole("grid", { hidden: true })[0]!
const scroller = () => document.querySelector<HTMLElement>("[data-part=scroller]")!
const cell = (r: number, c: number) => grid().querySelector<HTMLElement>(`[id$="-${r}-${c}"]`)!
const active = () => (grid().getAttribute("aria-activedescendant") ?? "").replace(/^.*?-(\d+-\d+)$/, "$1")
const spot = (r: number, c: number) => ({ clientX: HEAD_W + c * COL_W + 10, clientY: HEAD_H + r * ROW_H + 5 })
const press = (r: number, c: number, init: object = {}) => fireEvent.pointerDown(scroller(), { button: 0, ...spot(r, c), ...init })
const release = () => fireEvent.pointerUp(scroller())
const editor = () => document.querySelector<HTMLInputElement>("[data-sheet-hook=editor]")!
const key = (k: string, init: object = {}) => fireEvent.keyDown(grid(), { key: k, ...init })
const type = (text: string) => {
  if (!editor()) key(text.charAt(0))
  fireEvent.change(editor(), { target: { value: text } })
  editor().setSelectionRange(text.length, text.length)
}
const choose = async (label: string, where: object) => {
  fireEvent.contextMenu(scroller(), where)
  fireEvent.click(within(await screen.findByRole("menu")).getByText(label))
}
const header = (c: number) => ({ clientX: HEAD_W + c * COL_W + 10, clientY: 5 })
const side = (r: number) => ({ clientX: 5, clientY: HEAD_H + r * ROW_H + 5 })
const refs = () => [...document.querySelectorAll<HTMLElement>("[data-part=reference]")]

describe("pointing at cells in a formula", () => {
  test("a click puts the cell in, an operator and a drag add a range, each in one colour in the text and on the grid", async () => {
    const { at } = await mount()
    press(5, 5)
    release()
    type("=")
    press(0, 0)
    release()
    expect(editor().value).toBe("=A1")
    expect(active()).toBe("") // still typing in the same cell
    type("=A1+SUM(")
    press(1, 0)
    fireEvent.pointerMove(scroller(), spot(2, 0))
    release()
    expect(editor().value).toBe("=A1+SUM(A2:A3")
    expect(editor().selectionStart).toBe("=A1+SUM(A2:A3".length)
    expect(refs().map((el) => el.style.height)).toEqual([`${ROW_H}px`, `${2 * ROW_H}px`])
    const inText = [...document.querySelectorAll<HTMLElement>("[data-sheet-hook=editor]")][0]!.parentElement!.querySelectorAll<HTMLElement>("[data-part=formula-colors] span span")
    expect([...inText].map((el) => el.style.getPropertyValue("--ref"))).toEqual(refs().map((el) => el.style.getPropertyValue("--ref")))
    type("=A1+SUM(A2:A3)")
    fireEvent.keyDown(editor(), { key: "Enter" })
    expect(cell(5, 5).textContent).toBe("60")
    expect(at(5, 5)?.f).toBeDefined()
    expect(refs()).toHaveLength(0)
  })

  test("another click changes the reference just picked; a click with no formula, or after a number, leaves the cell", async () => {
    const { at } = await mount()
    press(5, 5)
    release()
    type("=")
    press(0, 0)
    release()
    press(2, 0)
    release()
    expect(editor().value).toBe("=A3")
    type("=5")
    press(0, 0)
    release()
    expect(editor()).toBeNull()
    expect([active(), cell(5, 5).textContent]).toEqual(["0-0", "5"])
    press(6, 5)
    release()
    type("text")
    press(0, 0)
    expect(at(6, 5)).toEqual({ v: "text" })
  })
})

describe("rows and columns", () => {
  test("hide a column: it goes, the arrows skip it, its cells stay, and the menu brings it back", async () => {
    const { tab, at } = await mount()
    await choose("Hide column", header(1))
    expect(cell(0, 1)).toBeNull()
    expect(cell(0, 2).style.left).toBe(`${COL_W}px`)
    expect(screen.queryByRole("columnheader", { name: "Column B" })).toBeNull()
    press(0, 0)
    key("ArrowRight")
    expect(active()).toBe("0-2")
    expect(at(0, 0)?.v).toBe(10)
    fireEvent.click(screen.getByRole("button", { name: "Show hidden columns" }))
    await waitFor(() => expect(tab().hiddenCols).toBeUndefined())
    expect(cell(0, 1)).not.toBeNull()
  })

  test("hide a row from the keyboard; the numbers keep their row", async () => {
    await mount()
    fireEvent.pointerDown(scroller(), { button: 0, ...side(1) })
    release()
    key("0", { code: "Digit0", ctrlKey: true, altKey: true })
    expect(cell(1, 0)).toBeNull()
    expect(cell(2, 0).parentElement!.style.top).toBe(`${ROW_H}px`)
    expect(screen.getByRole("rowheader", { name: "Row 3" })).toBeTruthy()
    press(0, 0)
    key("ArrowDown")
    expect(active()).toBe("2-0")
    key("z", { ctrlKey: true })
    expect(cell(1, 0).textContent).toBe("20")
  })

  test("move a column past its neighbour and it stays selected; a taller row pushes the ones below", async () => {
    const { at, tab } = await mount()
    await choose("Move column right", header(0))
    expect([at(0, 0)?.v, at(0, 1)?.v]).toEqual([undefined, 10])
    expect(active()).toBe("39-1")
    const handle = screen.getByRole("separator", { name: "Resize row 1" })
    fireEvent.pointerDown(handle, { button: 0, clientY: 100 })
    fireEvent.pointerMove(handle, { clientY: 130 })
    fireEvent.pointerUp(handle, { clientY: 130 })
    expect(tab().heights).toEqual({ [tab().rows[0]!]: ROW_H + 30 })
    expect(cell(1, 0).parentElement!.style.top).toBe(`${ROW_H + 30}px`)
    press(0, 0, { clientY: HEAD_H + ROW_H + 20 }) // still the first row
    expect(active()).toBe("0-0")
  })

  test("the size dialog refuses what is not a size and sets every selected column", async () => {
    const { tab } = await mount()
    fireEvent.pointerDown(scroller(), { button: 0, ...header(1) })
    fireEvent.pointerMove(scroller(), header(2))
    release()
    await choose("Column width…", header(2))
    const field = await screen.findByLabelText("Pixels (empty for the default)")
    fireEvent.change(field, { target: { value: "5" } })
    fireEvent.click(screen.getByRole("button", { name: "Apply" }))
    expect(await screen.findByText("Type a number from 32 to 800.")).toBeTruthy()
    fireEvent.change(field, { target: { value: "200" } })
    fireEvent.click(screen.getByRole("button", { name: "Apply" }))
    expect(tab().widths).toEqual({ [tab().cols[1]!]: 200, [tab().cols[2]!]: 200 })
  })

  test("a freeze past the viewport still leaves something to scroll", async () => {
    const { tab } = await mount()
    await choose("Freeze up to column I", spot(0, 8))
    expect(tab().freeze).toEqual({ rows: 0, cols: 9 })
    expect(cell(0, 0).closest("[data-pane]")).not.toBeNull()
    expect(cell(0, 7).closest("[data-pane]")).toBeNull()
  })

  test("the filter opens from the menu of a column", async () => {
    await mount()
    await choose("Filter…", header(0))
    expect(await screen.findByRole("searchbox", { name: /Search in/ }).catch(() => screen.findByLabelText(/Search in/))).toBeTruthy()
  })
})

describe("what a cell is", () => {
  test("the menu of a cell works on the cell pressed, not on the one selected before", async () => {
    const { at } = await mount()
    press(0, 0)
    release()
    await choose("Clear", spot(1, 0))
    expect([at(0, 0)?.v, at(1, 0)]).toEqual([10, undefined])
  })

  test("a checkbox toggles by click and by space, and clearing the format keeps it", async () => {
    const { at } = await mount()
    await choose("Checkbox", spot(0, 2))
    fireEvent.pointerDown(within(cell(0, 2)).getByRole("checkbox"), { button: 0, ...spot(0, 2) })
    expect(at(0, 2)).toEqual({ v: true, s: "k=check" })
    expect(within(cell(0, 2)).getByRole("checkbox").getAttribute("aria-checked")).toBe("true")
    key(" ")
    expect(at(0, 2)?.v).toBe(false)
    fireEvent.click(screen.getByRole("button", { name: "More" }))
    fireEvent.click(await screen.findByRole("menuitem", { name: "Clear formatting" }))
    expect(parseStyle(at(0, 2)?.s).k).toBe("check")
  })

  test("a dropdown offers its options, takes a typed one in any case, and refuses another value", async () => {
    const { at, tab } = await mount()
    await choose("Dropdown list…", spot(0, 2))
    fireEvent.change(await screen.findByLabelText("Options, one per line"), { target: { value: "Open\n Done \n\nOpen" } })
    fireEvent.click(screen.getByRole("button", { name: "Apply" }))
    expect(Object.values(tab().lists!)).toEqual([["Open", "Done"]])
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    press(4, 4)
    release()
    const arrow = within(cell(0, 2)).getByRole("button", { name: "Show the options" })
    fireEvent.pointerDown(arrow, { button: 0, ...spot(0, 2) })
    fireEvent.click(arrow)
    fireEvent.click(await screen.findByRole("menuitem", { name: "Done" }))
    expect(at(0, 2)).toEqual({ v: "Done", s: expect.stringMatching(/^k=list:/) }) // the option's colour is drawn, never written in the cell
    expect(cell(0, 2).getAttribute("data-fc")).toBe("purple")
    key("Enter")
    fireEvent.click(await screen.findByRole("menuitem", { name: "Open" }))
    expect(at(0, 2)?.v).toBe("Open")
    type("open")
    fireEvent.keyDown(editor(), { key: "Enter" })
    expect(at(0, 2)?.v).toBe("Open")
    press(0, 2)
    type("Never")
    fireEvent.keyDown(editor(), { key: "Enter" })
    expect(screen.getByRole("alert").textContent).toBe("That is not one of this list's options.")
    press(3, 3) // the refused text does not follow the pointer into another cell
    expect(editor().value).toBe("Never")
    fireEvent.keyDown(editor(), { key: "Escape" })
    expect([at(0, 2)?.v, at(3, 3)]).toEqual(["Open", undefined])
  })

  test("a rule colours the cells that pass, follows a change, and is deleted from the same dialog", async () => {
    const { at, tab } = await mount()
    await choose("Conditional formatting…", header(0))
    fireEvent.change(await screen.findByLabelText("Value"), { target: { value: "15" } })
    fireEvent.click(screen.getByRole("button", { name: "Add rule" }))
    expect(Object.values(tab().rules!)).toEqual([expect.objectContaining({ when: { op: "gt", a: "15" }, s: "fc=green", area: { cols: [tab().cols[0], tab().cols[0]] } })])
    expect([0, 1, 2].map((r) => cell(r, 0).getAttribute("data-fc"))).toEqual([null, "green", "green"])
    act(() => fireEvent.click(screen.getByRole("button", { name: "Close" })))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    press(0, 0)
    type("99")
    fireEvent.keyDown(editor(), { key: "Enter" })
    expect(cell(0, 0).getAttribute("data-fc")).toBe("green")
    expect(at(0, 0)).toEqual({ v: 99 }) // the colour is the rule's, never written in the cell
    await choose("Conditional formatting…", header(0))
    fireEvent.click(await screen.findByRole("button", { name: "Delete rule: Greater than 15" }))
    expect(tab().rules).toBeUndefined()
    expect(cell(0, 0).getAttribute("data-fc")).toBeNull()
  })

  test("a reader sees them and changes nothing", async () => {
    await mount(true)
    fireEvent.contextMenu(scroller(), header(0))
    const menu = await screen.findByRole("menu")
    for (const label of ["Hide column", "Column width…", "Conditional formatting…"]) expect(within(menu).getByText(label).closest("button")!.disabled).toBe(true)
    expect(within(menu).getByText("Filter…").closest("button")!.disabled).toBe(false)
  })
})
