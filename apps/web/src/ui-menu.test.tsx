// The shared menu pieces of @zorel/ui (floating panel, list, row, inline input, prompt dialog): render, keyboard, hover, dismiss.
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Button, ContextMenu, FloatingPanel, InlineInput, Menu, MenuGroup, MenuList, MenuRow, PromptDialog } from "@zorel/ui"
import { Pencil } from "@zorel/icons"
import { afterEach, expect, test, vi } from "vitest"

afterEach(cleanup)

test("floating panel: in the body, Escape and an outside press ask to close, a press inside does not", () => {
  const close = vi.fn()
  render(<FloatingPanel anchor={{ x: 10, y: 10 }} onDismiss={close}><button type="button">in</button></FloatingPanel>)
  const inside = screen.getByRole("button", { name: "in" })
  expect(inside.closest(".zr-floating")?.parentElement).toBe(document.body)
  fireEvent.pointerDown(inside)
  expect(close).not.toHaveBeenCalled()
  fireEvent.keyDown(window, { key: "Escape" })
  fireEvent.pointerDown(document.body)
  expect(close).toHaveBeenCalledTimes(2)
})

test("floating panel without onDismiss never closes itself", () => {
  render(<FloatingPanel anchor={{ left: 0, top: 0, width: 4, height: 4 }}>x</FloatingPanel>)
  fireEvent.keyDown(window, { key: "Escape" })
  expect(screen.getByText("x")).toBeTruthy()
})

test("menu row: icon column, description line, shortcut, check and a text-only picker", () => {
  const { container } = render(
    <MenuList label="List" role="listbox">
      <MenuRow role="option" label="Rename" description="Change the name" icon={Pencil} shortcut="F2" checked active onPress={() => {}} />
      <MenuRow role="option" label="Size 12" lead="check" checked onPress={() => {}} />
      <MenuRow role="option" label="Plain" onPress={() => {}} />
    </MenuList>
  )
  const [first, second, third] = screen.getAllByRole("option")
  expect(first!.getAttribute("aria-selected")).toBe("true")
  expect(first!.textContent).toContain("Change the name")
  expect(first!.querySelector(".zr-menu-check")).toBeTruthy()
  expect(second!.querySelector(".zr-menu-lead")).toBeNull()
  expect(second!.lastElementChild?.classList.contains("zr-menu-check")).toBe(true)
  // every row has the same fixed first column, even with no icon of its own
  expect(container.querySelectorAll(".zr-menu-lead").length).toBe(2)
  expect(third!.querySelector(".zr-menu-lead svg")).toBeTruthy()
})

test("context menu: hover moves the active row, typing jumps to a label, Home and End", () => {
  render(
    <ContextMenu at={{ x: 5, y: 5 }} label="M" onAction={() => {}} onClose={() => {}} entries={[
      { type: "item", id: "a", label: "Apple" }, { type: "item", id: "b", label: "Banana" }, { type: "item", id: "c", label: "Cherry" }
    ]} />
  )
  const [a, b, c] = screen.getAllByRole("menuitem")
  const menu = screen.getByRole("menu")
  fireEvent.pointerMove(c!)
  expect(document.activeElement).toBe(c)
  fireEvent.keyDown(menu, { key: "b" })
  expect(document.activeElement).toBe(b)
  fireEvent.keyDown(menu, { key: "Home" })
  expect(document.activeElement).toBe(a)
  fireEvent.keyDown(menu, { key: "End" })
  expect(document.activeElement).toBe(c)
})

test("inline input: Enter commits, Escape cancels without bubbling, leaving it empty cancels", () => {
  const commit = vi.fn()
  const cancel = vi.fn()
  const outer = vi.fn()
  // biome-ignore lint/a11y/noStaticElementInteractions: the wrapper only observes keys bubbling out of the input, to prove Escape does not reach it.
  render(<div onKeyDown={outer}><InlineInput label="Name" value="Old" onCommit={commit} onCancel={cancel} /></div>)
  const input = screen.getByLabelText("Name") as HTMLInputElement
  fireEvent.change(input, { target: { value: "New" } })
  fireEvent.keyDown(input, { key: "Enter" })
  expect(commit).toHaveBeenCalledWith("New")
  fireEvent.keyDown(input, { key: "Escape" })
  expect(cancel).toHaveBeenCalledTimes(1)
  expect(outer).not.toHaveBeenCalledWith(expect.objectContaining({ key: "Escape" }))
  fireEvent.change(input, { target: { value: "  " } })
  fireEvent.blur(input)
  expect(cancel).toHaveBeenCalledTimes(2)
})

test("prompt dialog: submits the trimmed text; cancel closes", async () => {
  const submit = vi.fn()
  const cancel = vi.fn()
  render(<PromptDialog isOpen title="Name it" label="Name" initial="v1" confirm="Save" cancel="Cancel" onSubmit={submit} onCancel={cancel} />)
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "  Final  " } })
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  expect(submit).toHaveBeenCalledWith("Final")
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
  expect(cancel).toHaveBeenCalled()
})

test("a tall context menu uses extra columns only while the viewport needs them", () => {
  const entries = ["Copy", "Paste", "Delete"].map((label) => ({ type: "item" as const, id: label, label }))
  render(<ContextMenu at={{ x: 5, y: 5 }} label="Actions" entries={entries} onAction={vi.fn()} onClose={vi.fn()} />)
  const menu = screen.getByRole("menu")
  const panel = menu.parentElement!
  menu.style.columnGap = "12px"
  panel.style.maxWidth = "500px"
  Object.defineProperty(menu, "offsetWidth", { value: 200 })
  Object.defineProperties(panel, {
    offsetWidth: { value: 214 },
    clientHeight: { value: 100 },
    scrollHeight: { get: () => menu.style.columnCount === "2" ? 100 : 160, configurable: true }
  })
  fireEvent.resize(window)
  expect(menu.style.columnCount).toBe("2")
  expect(menu.style.width).toBe("412px")
  Object.defineProperty(panel, "scrollHeight", { value: 100 })
  fireEvent.resize(window)
  expect(menu.style.columnCount).toBe("")
  expect(menu.hasAttribute("data-compact")).toBe(false)
})

test("a button's menu and the pointer's menu draw the same entries alike: icons by action, the destructive rows apart", async () => {
  const entries = [{ type: "item" as const, id: "rename", label: "Rename" }, { type: "item" as const, id: "delete", label: "Delete", danger: true }]
  render(<Menu trigger={<Button>Open</Button>} items={entries} onAction={() => {}} />)
  fireEvent.click(screen.getByRole("button", { name: "Open" }))
  const menu = await screen.findByRole("menu")
  expect(menu.querySelectorAll(".zr-context-sep")).toHaveLength(1)
  expect(menu.querySelectorAll(".zr-menu-lead svg")).toHaveLength(2)
  cleanup()
  render(<ContextMenu at={{ x: 5, y: 5 }} label="M" onAction={() => {}} onClose={() => {}} entries={entries} />)
  expect(screen.getByRole("menu").querySelectorAll(".zr-context-sep")).toHaveLength(1)
  expect(screen.getByRole("menu").querySelectorAll(".zr-menu-lead svg")).toHaveLength(2)
})

test("a picker's menu has headings and no icon column; a group names itself", async () => {
  render(<Menu trigger={<Button>Pick</Button>} items={[{ id: "all", label: "All", checked: true }, { type: "section", label: "Agents" }, { id: "a", label: "Rita", checked: false, trailing: 3 }]} onAction={() => {}} />)
  fireEvent.click(screen.getByRole("button", { name: "Pick" }))
  const menu = await screen.findByRole("menu")
  expect(screen.getByText("Agents")).toBeTruthy()
  expect(menu.querySelector(".zr-menu-lead")).toBeNull()
  cleanup()
  render(<MenuList label="L" role="listbox"><MenuGroup label="Lists"><MenuRow role="option" label="Bullets" onPress={() => {}} /></MenuGroup></MenuList>)
  expect(screen.getByRole("group", { name: "Lists" })).toBeTruthy()
})
