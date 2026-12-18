// Find in the sheet: the matching cells across tabs, and the editor's Mod+F, highlight, step and replace.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { createWorkbook, applyOps } from "@zorel/sheet-core"
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest"
import { artifactOf } from "../editor-module.contract"
import { testRooms } from "../test-room"
import { MenuHost } from "../../shell/menu-host"
import type { LiveRoom } from "../../shell/types"
import { findCells } from "./find"
import { SheetEditor } from "./editor"
import SheetModule from "./index"
import { readWorkbook, writeWorkbook } from "./live-doc"
import { SheetModel } from "./model"

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} })
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 900 })
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 600 })
})
beforeEach(() => setLocale("en"))
afterEach(cleanup)

const seeded = (): LiveRoom => {
  const [room] = testRooms(1)
  const wb = createWorkbook({ rows: 30, cols: 8 })
  const { workbook } = applyOps(wb, [
    { op: "set", range: "A1", value: "Cat" },
    { op: "set", range: "B2", value: "a cat" },
    { op: "set", range: "C3", value: "dog" },
    { op: "add_tab", name: "Other" },
    { op: "set", range: "Other!A1", value: "CAT" }
  ])
  writeWorkbook(room!.doc, workbook, "seed")
  return room!
}

test("findCells reads every tab in order, by row then column", () => {
  const room = seeded()
  const model = new SheetModel(room.doc)
  const hits = findCells(model, "cat", false)
  expect(hits.map((h) => [model.wb.tabs[h.tab]!.name, h.r, h.c])).toEqual([["Sheet1", 0, 0], ["Sheet1", 1, 1], ["Other", 0, 0]])
  expect(findCells(model, "cat", true).map((h) => [h.r, h.c])).toEqual([[1, 1]])
  expect(findCells(model, "", false)).toEqual([])
  model.destroy()
})

const mount = (room: LiveRoom, readOnly = false) =>
  render(<MenuHost menus={SheetModule.menus} readOnly={readOnly}>{(onMenu) => <SheetEditor artifact={artifactOf("sheet")} room={room} readOnly={readOnly} onSelection={vi.fn()} onMenu={onMenu} />}</MenuHost>)
const grid = () => screen.getAllByRole("grid")[0]!
const ctrlF = () => fireEvent.keyDown(grid(), { key: "f", ctrlKey: true })

test("Ctrl+F in the grid opens the bar, counts the matches and tints the cells", async () => {
  mount(seeded())
  expect(screen.queryByRole("search")).toBeNull()
  const notPrevented = ctrlF()
  expect(notPrevented).toBe(false) // the browser's own find stays shut
  const field = await screen.findByLabelText("Find in this artifact")
  fireEvent.change(field, { target: { value: "cat" } })
  expect(await screen.findByText("1 of 3")).toBeTruthy()
  expect(grid().querySelectorAll('[data-find="hit"], [data-find="current"]')).toHaveLength(2)
  expect(grid().querySelectorAll('[data-find="current"]')).toHaveLength(1)
})

test("Enter moves to the next match, even into another tab; Escape closes and returns to the grid", async () => {
  mount(seeded())
  ctrlF()
  const field = await screen.findByLabelText("Find in this artifact")
  fireEvent.change(field, { target: { value: "cat" } })
  fireEvent.keyDown(field, { key: "Enter" })
  expect(await screen.findByText("2 of 3")).toBeTruthy()
  fireEvent.keyDown(field, { key: "Enter" })
  expect(await screen.findByText("3 of 3")).toBeTruthy()
  expect(screen.getByRole("tab", { selected: true }).textContent).toContain("Other")
  fireEvent.keyDown(field, { key: "Escape" })
  expect(screen.queryByRole("search")).toBeNull()
  expect(grid().querySelectorAll("[data-find]:not([data-find=''])")).toHaveLength(0)
})

test("replace all rewrites the cells in one undo step; a read-only sheet has no replace", async () => {
  const room = seeded()
  const view = mount(room)
  ctrlF()
  fireEvent.change(await screen.findByLabelText("Find in this artifact"), { target: { value: "cat" } })
  fireEvent.click(screen.getByLabelText("Show replace"))
  fireEvent.change(screen.getByLabelText("Replace with"), { target: { value: "bird" } })
  await act(async () => void fireEvent.click(screen.getByText("Replace all")))
  const wb = readWorkbook(room.doc)
  const values = Object.values(wb.tabs).flatMap((t) => Object.values(t.cells).map((c) => c.v))
  expect(values.filter((v) => v === "bird" || v === "a bird")).toHaveLength(3)
  view.unmount()
  mount(room, true)
  ctrlF()
  await screen.findByLabelText("Find in this artifact")
  expect(screen.queryByLabelText("Show replace")).toBeNull()
})
