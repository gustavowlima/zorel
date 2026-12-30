import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeAll, expect, test, vi } from "vitest"
import { ColorPicker, type PickerLabels } from "./index"
import { loadRecents } from "./recents"

beforeAll(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }))
afterEach(() => { cleanup(); localStorage.clear() })

const labels: PickerLabels = { color: "Color", custom: "Custom color", hex: "Hex color", invalid: "Use #rrggbb", mixed: "Mixed" }
const NAMES: Record<string, string> = { red: "Red", blue: "Blue", pink: "Pink", "#aabbcc": "#aabbcc" }

const sample = (over: { value?: string; onChange?: (v: string) => void } = {}) =>
  render(
    <ColorPicker kind="test" value={over.value ?? "blue"} onChange={over.onChange ?? vi.fn()} nameOf={(v) => NAMES[v] ?? v} cssOf={(v) => (v.startsWith("#") ? v : "tomato")} labels={labels}>
      <ColorPicker.Trigger />
      <ColorPicker.Panel>
        <ColorPicker.Palette label="Palette" rows={[["red", "blue", "pink"], ["#fdd", "#ddf"]]} />
        <ColorPicker.Divider />
        <ColorPicker.Section label="In this board" colors={["#aabbcc"]} />
        <ColorPicker.Section label="Recent" colors={[]} />
        <ColorPicker.Custom />
      </ColorPicker.Panel>
    </ColorPicker>
  )
const open = () => fireEvent.click(screen.getByRole("button", { name: "Color" }))

test("the trigger opens a dialog of radios; the current colour is checked, names come from nameOf", () => {
  sample()
  open()
  const dialog = screen.getByRole("dialog", { name: "Color" })
  expect(within(dialog).getAllByRole("radiogroup").map((g) => g.getAttribute("aria-label"))).toEqual(["Palette", "Palette", "In this board"])
  expect(within(dialog).getByRole("radio", { name: "Blue" }).getAttribute("aria-checked")).toBe("true")
  expect(within(dialog).getByRole("radio", { name: "Red" }).getAttribute("aria-checked")).toBe("false")
  expect(within(dialog).getByRole("radio", { name: "#aabbcc" })).toBeTruthy()
  expect(within(dialog).queryByText("Recent")).toBeNull() // an empty section draws nothing
  expect(dialog.querySelector("hr")).toBeTruthy()
})

test("picking a swatch applies it and closes", () => {
  const onChange = vi.fn()
  sample({ onChange })
  open()
  fireEvent.click(screen.getByRole("radio", { name: "Pink" }))
  expect(onChange).toHaveBeenCalledWith("pink")
  expect(screen.queryByRole("dialog")).toBeNull()
})

test("arrow keys move between swatches and rows", () => {
  sample()
  open()
  const blue = screen.getByRole("radio", { name: "Blue" })
  blue.focus()
  fireEvent.keyDown(blue, { key: "ArrowRight" })
  expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Pink" }))
  fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" })
  fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" })
  expect(document.activeElement).toBe(screen.getByRole("radio", { name: "#ddf" }))
  fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" })
  expect(document.activeElement).toBe(blue)
})

test("Escape closes the panel", () => {
  sample()
  open()
  fireEvent.keyDown(window, { key: "Escape" })
  expect(screen.queryByRole("dialog")).toBeNull()
})

test("custom colour: only a valid hex is applied and remembered", () => {
  const onChange = vi.fn()
  sample({ onChange })
  open()
  fireEvent.click(screen.getByRole("radio", { name: "Custom color" }))
  const field = screen.getByRole("textbox", { name: "Hex color" })
  fireEvent.change(field, { target: { value: "#12" } })
  fireEvent.keyDown(field, { key: "Enter" })
  expect(screen.getByRole("alert").textContent).toBe("Use #rrggbb")
  expect(onChange).not.toHaveBeenCalled()
  fireEvent.change(field, { target: { value: "ABCDEF" } })
  fireEvent.keyDown(field, { key: "Enter" })
  expect(onChange).toHaveBeenCalledWith("#abcdef")
  expect(loadRecents("test")[0]).toBe("#abcdef")
})

test("opening the custom colour and leaving it changes nothing", () => {
  const onChange = vi.fn()
  sample({ onChange })
  open()
  fireEvent.click(screen.getByRole("radio", { name: "Custom color" }))
  fireEvent.blur(screen.getByRole("textbox", { name: "Hex color" }))
  expect(onChange).not.toHaveBeenCalled()
})

test("the document's colours lead with the last used; a custom one of another document stands apart", () => {
  localStorage.setItem("zorel.colors.recent.test", JSON.stringify(["blue", "#123456"]))
  render(
    <ColorPicker kind="test" value="red" onChange={vi.fn()} nameOf={(v) => NAMES[v] ?? v} cssOf={(v) => v} labels={labels}>
      <ColorPicker.Trigger />
      <ColorPicker.StandardPanel rows={[["red", "pink"]]} used={["red", "blue"]} usedLabel="In this document" />
    </ColorPicker>
  )
  open()
  const names = (group: string) => within(screen.getByRole("radiogroup", { name: group })).getAllByRole("radio").map((r) => r.getAttribute("aria-label"))
  expect(names("In this document")).toEqual(["Blue", "Red"])
  expect(names("Recent")).toEqual(["#123456"])
})
