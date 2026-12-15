import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Bold, Italic, Sigma } from "@zorel/icons"
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest"
import { Dock } from "./dock"

afterEach(cleanup)
const press = vi.fn()

const sample = (extra?: { custom?: boolean }) => (
  <Dock label="Tools">
    <Dock.Group id="a">
      <Dock.Button id="bold" icon={Bold} label="Bold" shortcut="⌘B" pressed onPress={press} />
    </Dock.Group>
    <Dock.Group id="b" foldRank={2}>
      <Dock.Button id="italic" icon={Italic} label="Italic" onPress={press} />
      <Dock.Menu label="Functions" icon={Sigma} rows={[{ type: "row", id: "sum", label: "Sum", onPress: press }]} />
    </Dock.Group>
    <Dock.Group id="c" foldRank={1}>
      <Dock.Menu label="Colors" panel={() => <p>palette</p>} />
    </Dock.Group>
    {extra?.custom && (
      <Dock.Group id="custom">
        <select aria-label="Custom" />
      </Dock.Group>
    )}
    <Dock.Overflow label="More" rows={[{ type: "row", id: "x", label: "Extra", onPress: press }]} />
    <Dock.Trailing>
      <button type="button">Ask</button>
    </Dock.Trailing>
  </Dock>
)

describe("Dock", () => {
  beforeAll(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} })
  })
  test("draws groups with separators, a dropdown that picks, and the trailing slot", async () => {
    render(sample())
    expect(screen.getAllByRole("separator").length).toBe(4) // a | b | c | more | ask
    expect(screen.getByRole("button", { name: "Bold" }).getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(screen.getByRole("button", { name: "Functions" }))
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sum" }))
    expect(press).toHaveBeenCalled()
    expect(screen.queryByRole("menuitem", { name: "Sum" })).toBeNull() // picking closes the menu
    fireEvent.click(screen.getByRole("button", { name: "More" }))
    expect(await screen.findByRole("menuitem", { name: "Extra" })).toBeTruthy()
  })
  test("a panel tool opens its own panel", async () => {
    render(sample())
    fireEvent.click(screen.getByRole("button", { name: "Colors" }))
    expect(await screen.findByText("palette")).toBeTruthy()
  })
  test("too wide: groups with a rank fold into the … menu lowest first; custom children and unranked groups stay", async () => {
    const wide = vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(1000)
    const narrow = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100)
    render(sample({ custom: true }))
    expect(screen.queryByRole("button", { name: "Italic" })).toBeNull()
    expect(screen.getByRole("button", { name: "Bold" })).toBeTruthy() // no rank: stays
    expect(screen.getByRole("combobox", { name: "Custom" })).toBeTruthy() // custom child, no rank: stays
    fireEvent.click(screen.getByRole("button", { name: "More" }))
    expect(await screen.findByRole("menuitem", { name: "Italic" })).toBeTruthy()
    expect(screen.getByRole("menuitem", { name: "Sum" })).toBeTruthy() // a folded dropdown lists its rows
    expect(screen.getByRole("menuitem", { name: "Extra" })).toBeTruthy()
    wide.mockRestore()
    narrow.mockRestore()
  })
})
