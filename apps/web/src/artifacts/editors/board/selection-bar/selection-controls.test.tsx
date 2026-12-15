import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { BoardElement } from "@zorel/board-core"
import { afterEach, beforeAll, expect, test, vi } from "vitest"
import type { BoardController, UiState } from "../controller"
import { loadPrefs } from "../tool-options/prefs"
import { element } from "../menus"
import { SelectionControls } from "./selection-bar"

beforeAll(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }))
afterEach(cleanup)

const el = (type: BoardElement["type"], extra: Partial<BoardElement> = {}): BoardElement => ({ id: type, type, x: 0, y: 0, w: 100, h: 60, rotation: 0, frameId: null, style: { color: "yellow" }, text: "", ...extra })
const ui = (over: Partial<UiState> = {}): UiState => ({ tool: "select", selection: ["a"], canUndo: false, canRedo: false, zoom: 1, editing: null, count: 1, box: { x: 300, y: 200, w: 100, h: 60 }, interacting: false, prefs: loadPrefs(), ...over })
const fake = (els: BoardElement[], edit = vi.fn()) => ({ canEdit: true, selectedElements: () => els, shown: { background: "default", elements: els }, size: { w: 1000, h: 600 }, edit, alignSelection: vi.fn(), groupSelection: vi.fn(), ungroupSelection: vi.fn() }) as unknown as BoardController

test("a note shows its controls and Bold edits the selection", () => {
  const edit = vi.fn()
  render(<SelectionControls controller={fake([el("note")], edit)} ui={ui()} />)
  expect(screen.getByRole("toolbar", { name: /selection options|opções da seleção/i })).toBeTruthy()
  for (const name of [/note size|tamanho da nota/i, /^font$|^fonte$/i, /text color|cor do texto/i, /text weight|peso do texto/i, /text size|tamanho do texto/i, /text align|alinhamento/i, /^lock$|^bloquear$/i]) expect(screen.getByRole("button", { name })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: /text weight|peso do texto/i }))
  fireEvent.click(screen.getByRole("menuitem", { name: /^bold$|^negrito$/i }))
  expect(edit).toHaveBeenCalledWith({ weight: "bold" })
})

test("the size control shows the size, takes a typed number (clamped) and presets", () => {
  const edit = vi.fn()
  render(<SelectionControls controller={fake([el("note", { style: { color: "yellow", fontPx: 24 } })], edit)} ui={ui()} />)
  const trigger = screen.getByRole("button", { name: /text size|tamanho do texto/i })
  expect(trigger.textContent).toContain("24")
  fireEvent.click(trigger)
  const field = screen.getByRole("textbox", { name: /text size|tamanho do texto/i }) as HTMLInputElement
  expect(field.value).toBe("24")
  fireEvent.change(field, { target: { value: "500" } })
  fireEvent.keyDown(field, { key: "Enter" })
  expect(edit).toHaveBeenLastCalledWith({ fontPx: 200 })
  fireEvent.click(screen.getByRole("button", { name: /text size|tamanho do texto/i }))
  fireEvent.click(screen.getByRole("menuitem", { name: "48" }))
  expect(edit).toHaveBeenLastCalledWith({ fontPx: 48 })
  fireEvent.click(screen.getByRole("button", { name: /text size|tamanho do texto/i }))
  fireEvent.click(screen.getByRole("menuitem", { name: /^auto/i }))
  expect(edit).toHaveBeenLastCalledWith({ fontPx: undefined, fontSize: "auto" })
})

test("a size token shows its px, auto shows Auto; free text has no Auto row", () => {
  const { unmount } = render(<SelectionControls controller={fake([el("note", { style: { color: "yellow", fontSize: "l" } })])} ui={ui()} />)
  expect(screen.getByRole("button", { name: /text size|tamanho do texto/i }).textContent).toContain("26")
  unmount()
  render(<SelectionControls controller={fake([el("text")])} ui={ui()} />)
  fireEvent.click(screen.getByRole("button", { name: /text size|tamanho do texto/i }))
  expect(screen.queryByRole("menuitem", { name: /^auto/i })).toBeNull()
})

test("text colour writes textColor, and on free text the colour itself", () => {
  const edit = vi.fn()
  const { unmount } = render(<SelectionControls controller={fake([el("note")], edit)} ui={ui()} />)
  fireEvent.click(screen.getByRole("button", { name: /text color|cor do texto/i }))
  fireEvent.click(screen.getAllByRole("radio", { name: /^red$|^vermelho$/i })[0]!)
  expect(edit).toHaveBeenLastCalledWith({ textColor: "red" })
  unmount()
  render(<SelectionControls controller={fake([el("text")], edit)} ui={ui()} />)
  fireEvent.click(screen.getByRole("button", { name: /text color|cor do texto/i }))
  fireEvent.click(screen.getAllByRole("radio", { name: /^red$|^vermelho$/i })[0]!)
  expect(edit).toHaveBeenLastCalledWith({ color: "red" })
})

test("an arrow shows route, heads and line, and no text controls", () => {
  render(<SelectionControls controller={fake([el("arrow")])} ui={ui()} />)
  expect(screen.getByRole("button", { name: /connector|conector/i })).toBeTruthy()
  expect(screen.getByRole("button", { name: /^line$|^linha$/i })).toBeTruthy()
  expect(screen.queryByRole("button", { name: /bold|negrito/i })).toBeNull()
})

test("two elements add align and group; the colour trigger offers the picker", () => {
  const c = fake([el("note", { id: "a" }), el("rect", { id: "b" })])
  render(<SelectionControls controller={c} ui={ui()} />)
  expect(screen.getByRole("button", { name: /align and distribute|alinhar e distribuir/i })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: /^group$|^agrupar$/i }))
  expect(c.groupSelection).toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: /^color$|^cor$/i }))
  expect(screen.getAllByRole("radio").length).toBeGreaterThan(28)
})

test("the bar is hidden while dragging, while typing, with no selection or on another tool", () => {
  const c = fake([el("note")])
  for (const over of [{ interacting: true }, { box: null }, { tool: "hand" as const }]) {
    const { container, unmount } = render(<SelectionControls controller={c} ui={ui(over)} />)
    expect(container.querySelector(".brd-selbar")).toBeNull()
    unmount()
  }
})

test("the context menu follows the one order: ask, edit, order and lock, link and export, delete last", () => {
  const ids = (target: string) => element({ readOnly: false, target }).map((e) => (e.type === "item" ? e.id : "|"))
  expect(ids("element")).toEqual(["ask", "comment", "|", "edit", "duplicate", "cut", "copy", "paste", "paste-replace", "|", "front", "forward", "backward", "back", "lock", "unlock-all", "|", "copy-link", "copy-png", "export-png", "export-svg", "|", "delete"])
  expect(ids("locked")).toContain("unlock")
  expect(element({ readOnly: true, target: "element" }).filter((e) => e.type === "item" && e.disabled).length).toBeGreaterThan(8)
})
