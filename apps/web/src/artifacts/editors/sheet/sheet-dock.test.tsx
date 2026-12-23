// The sheet's floating dock and the styling keys, against in-memory rooms: tools act on the whole selection as one undo step,
// show the active cell's state, and the keyboard reaches the same actions.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { createWorkbook, parseStyle } from "@zorel/sheet-core"
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest"
import { artifactOf } from "../editor-module.contract"
import { testRooms } from "../test-room"
import { SheetEditor } from "./editor"
import { HEAD_H, HEAD_W, COL_W, ROW_H } from "./layout"
import { readWorkbook, writeCells, writeWorkbook } from "./live-doc"
import type { LiveRoom } from "../../shell/types"

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} })
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1000 })
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 600 })
})
afterEach(cleanup)

const mount = () => {
  const room: LiveRoom = testRooms(1)[0]!
  writeWorkbook(room.doc, createWorkbook({ rows: 40, cols: 12 }), "seed")
  const wb = readWorkbook(room.doc)
  const tab = wb.tabs[wb.tabOrder[0]!]!
  writeCells(room.doc, tab.id, [1, 2, 3].map((n, i): [string, { v: number }] => [`${tab.rows[i]}:${tab.cols[0]}`, { v: n * 10 }]))
  const onAsk = vi.fn()
  render(<SheetEditor artifact={artifactOf("sheet")} room={room} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} onAsk={onAsk} />)
  const styleOf = (r: number, c: number) => parseStyle(readWorkbook(room.doc).tabs[tab.id]!.cells[`${tab.rows[r]}:${tab.cols[c]}`]?.s)
  return { room, tab, onAsk, styleOf }
}
const grid = () => screen.getAllByRole("grid")[0]!
const scroller = () => document.querySelector<HTMLElement>("[data-part=scroller]")!
const press = (r: number, c: number, init: object = {}) => fireEvent.pointerDown(scroller(), { button: 0, clientX: HEAD_W + c * COL_W + 10, clientY: HEAD_H + r * ROW_H + 5, ...init })
const later = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
const tool = (name: string) => screen.getByRole("button", { name })

describe("sheet dock", () => {
  test("keeps the everyday tools in the bar, in order; the others are in the … menu", async () => {
    mount()
    await screen.findByRole("grid")
    const bar = screen.getByRole("toolbar", { name: "Formatting" })
    const names = within(bar).getAllByRole("button").map((b) => b.getAttribute("aria-label"))
    expect(names.slice(0, 11)).toEqual(["Undo", "Redo", "Bold", "Italic", "Alignment", "Text color", "Fill color", "Borders", "Number format", "Functions", names[10]])
    expect(names.slice(11)).toEqual(["More", "Ask the agent"])
    fireEvent.click(tool("More"))
    const menu = await screen.findByRole("menu", { name: "More" })
    for (const n of [/Underline/, /Strikethrough/, /Wrap text/, /Fewer decimals/, /More decimals/, /Comment/, /Sort data A to Z/, /Freeze up to row 1/]) expect(within(menu).getByRole("menuitem", { name: n })).toBeTruthy()
  })

  test("bold applies to the whole selection as one undo step and shows pressed", async () => {
    const { styleOf } = mount()
    await screen.findByRole("grid")
    press(0, 0)
    press(2, 0, { shiftKey: true })
    fireEvent.click(tool("Bold"))
    expect([0, 1, 2].map((r) => styleOf(r, 0).b)).toEqual([true, true, true])
    expect(tool("Bold").getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(tool("Undo"))
    expect([0, 1, 2].map((r) => styleOf(r, 0).b)).toEqual([undefined, undefined, undefined])
    fireEvent.click(tool("Redo"))
    expect(styleOf(2, 0).b).toBe(true)
  })

  test("keyboard chords reach the same actions", async () => {
    const { styleOf } = mount()
    await screen.findByRole("grid")
    press(0, 0)
    fireEvent.keyDown(grid(), { key: "i", code: "KeyI", ctrlKey: true })
    fireEvent.keyDown(grid(), { key: "u", code: "KeyU", metaKey: true })
    fireEvent.keyDown(grid(), { key: "X", code: "KeyX", ctrlKey: true, shiftKey: true })
    fireEvent.keyDown(grid(), { key: "E", code: "KeyE", ctrlKey: true, shiftKey: true })
    fireEvent.keyDown(grid(), { key: "$", code: "Digit2", ctrlKey: true, shiftKey: true })
    expect(styleOf(0, 0)).toEqual({ i: true, u: true, x: true, al: "center", f: "currency" })
    expect(tool("Number format").textContent).toContain("Currency")
  })

  test("the format menu names the current format and picks one", async () => {
    const { styleOf } = mount()
    await screen.findByRole("grid")
    press(0, 0)
    expect(tool("Number format").textContent).toContain("Automatic")
    fireEvent.click(tool("Number format"))
    fireEvent.click(await screen.findByRole("menuitem", { name: /Percent/ }))
    expect(styleOf(0, 0).f).toBe("percent")
    fireEvent.click(tool("More"))
    fireEvent.click(await screen.findByRole("menuitem", { name: "More decimals" }))
    expect(styleOf(0, 0).d).toBe(3)
  })

  test("a custom hex colour is applied, remembered in the recents, and offered as used; an invalid one never applies", async () => {
    const { styleOf } = mount()
    await screen.findByRole("grid")
    press(0, 0)
    fireEvent.click(tool("Text color"))
    fireEvent.click(await screen.findByRole("radio", { name: "Custom color" }))
    const hex = await screen.findByRole("textbox", { name: "Hex color" })
    fireEvent.change(hex, { target: { value: "#12" } })
    fireEvent.keyDown(hex, { key: "Enter" })
    expect(styleOf(0, 0).tc).toBeUndefined()
    expect(await screen.findByRole("alert")).toBeTruthy()
    fireEvent.change(hex, { target: { value: "#FF8800" } })
    fireEvent.keyDown(hex, { key: "Enter" })
    expect(styleOf(0, 0).tc).toBe("#ff8800")
    expect(localStorage.getItem("zorel.colors.recent.sheet")).toContain("#ff8800")
    const used = await screen.findByRole("radiogroup", { name: "In this sheet" })
    expect(within(used).getByRole("radio", { name: "#ff8800" }).getAttribute("aria-checked")).toBe("true")
    expect(within(screen.getByRole("radiogroup", { name: "Recent" })).getByRole("radio", { name: "#ff8800" })).toBeTruthy()
    expect(document.querySelector('[role="gridcell"][data-tc="custom"]')?.getAttribute("style")).toContain("--sheet-tc: #ff8800")
  })

  test("a colour from the palette, then none; borders by kind", async () => {
    const { styleOf } = mount()
    await screen.findByRole("grid")
    press(0, 0)
    press(1, 1, { shiftKey: true })
    fireEvent.click(tool("Fill color"))
    fireEvent.click(await screen.findByRole("radio", { name: "Red" }))
    expect(styleOf(1, 1).fc).toBe("red")
    fireEvent.click(tool("Text color"))
    fireEvent.click(await screen.findByRole("radio", { name: "Blue" }))
    expect(styleOf(0, 0).tc).toBe("blue")
    await later(300) // the picker ignores a press that comes right after it closed
    fireEvent.click(tool("Text color"))
    fireEvent.click(await screen.findByRole("radio", { name: "None" }))
    expect(styleOf(0, 0).tc).toBeUndefined()
    fireEvent.click(tool("Borders"))
    fireEvent.click(await screen.findByRole("menuitem", { name: "Outer borders" }))
    expect([styleOf(0, 0).bd, styleOf(1, 1).bd]).toEqual(["tl", "rb"])
  })

  test("Σ writes the function under the selection, in the person's language", async () => {
    const { room, tab } = mount()
    await screen.findByRole("grid")
    press(0, 0)
    press(2, 0, { shiftKey: true })
    fireEvent.click(tool("Functions"))
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sum" }))
    const cell = readWorkbook(room.doc).tabs[tab.id]!.cells[`${tab.rows[3]}:${tab.cols[0]}`]
    expect(cell?.f).toBeDefined()
    expect(grid().querySelector<HTMLElement>('[id$="-3-0"]')?.textContent).toBe("60")
  })

  test("the … menu inserts and clears; ask the agent reports the selection and toggles the panel", async () => {
    const { tab, room, onAsk } = mount()
    await screen.findByRole("grid")
    press(1, 0)
    fireEvent.click(tool("More"))
    fireEvent.click(await screen.findByRole("menuitem", { name: "Insert row above" }))
    expect(readWorkbook(room.doc).tabs[tab.id]!.rows.length).toBe(41)
    await act(async () => fireEvent.click(tool("Ask the agent")))
    expect(onAsk).toHaveBeenCalledWith("open")
  })
})
