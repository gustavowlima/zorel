import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { AgentFace, Button, Dialog, Field, IconButton, Menu, SearchField, Select, Switch, Tabs, hueColor } from "@zorel/ui"
import { Plus } from "@zorel/icons"
import { afterEach, expect, test, vi } from "vitest"

afterEach(cleanup)

test("a button runs its action, and the primary one is the solid one", () => {
  const press = vi.fn()
  render(<Button variant="primary" onPress={press}>Save</Button>)
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  expect(press).toHaveBeenCalledOnce()
  expect(screen.getByRole("button").getAttribute("data-variant")).toBe("primary")
})

test("an icon button is named by its label", () => {
  render(<IconButton icon={Plus} label="New task" />)
  expect(screen.getByRole("button", { name: "New task" })).toBeTruthy()
})

test("a field is labelled and shows its error", () => {
  render(<Field label="Name" error="Required" />)
  expect(screen.getByLabelText("Name")).toBeTruthy()
  expect(screen.getByText("Required")).toBeTruthy()
})

test("form controls and filters share a shape; actions have their own", () => {
  const choice = { options: [{ id: "a", label: "One" }], value: "a", onChange: vi.fn() }
  const { container } = render(<>
    <Field label="Name" /><Field label="Notes" multiline />
    <SearchField label="Search" value="" onChange={vi.fn()} />
    <Select label="Model" {...choice} /><Select label="Filter" prefix="Filter:" {...choice} /><Button>Save</Button>
  </>)
  const fields = container.querySelectorAll(".zr-input, .zr-search, .zr-select-trigger")
  for (const field of fields) {
    expect(field.classList.contains("bg-field")).toBe(true)
    expect(field.classList.contains("border-border-field")).toBe(true)
  }
  expect([...fields].map((field) => field.className.match(/\brounded-[\w-]+/g))).toEqual([
    ["rounded-item"], ["rounded-item"], ["rounded-item"], ["rounded-item"], ["rounded-item"]
  ])
  expect(screen.getByRole("button", { name: "Save" }).classList.contains("rounded-control")).toBe(true)
})

test("a select shows an option's mark and puts the options of a group under its heading", () => {
  render(<Select label="Where" prefix="Where:" value="a" onChange={() => {}} options={[{ id: "a", label: "Ana", mark: <i data-testid="face" /> }, { id: "b", label: "Site", group: "Projects" }]} />)
  const trigger = screen.getByRole("button", { name: /Where/ })
  expect(trigger.textContent).toContain("Where:")
  expect(trigger.querySelector("[data-testid=face]")).toBeTruthy()
  fireEvent.click(trigger)
  expect(screen.getByRole("group", { name: "Projects" }).textContent).toContain("Site")
})

test("a dialog shows its title when open and nothing when closed", () => {
  const { rerender } = render(<Dialog title="New agent" isOpen onClose={() => {}}>body</Dialog>)
  expect(screen.getByRole("dialog", { name: "New agent" })).toBeTruthy()
  rerender(<Dialog title="New agent" isOpen={false} onClose={() => {}}>body</Dialog>)
  expect(screen.queryByRole("dialog")).toBeNull()
})

test("a menu opens and reports the chosen item", () => {
  const chosen = vi.fn()
  render(<Menu trigger={<Button>More</Button>} items={[{ id: "rename", label: "Rename" }, { id: "delete", label: "Delete", danger: true }]} onAction={chosen} />)
  fireEvent.click(screen.getByRole("button", { name: "More" }))
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }))
  expect(chosen).toHaveBeenCalledWith("delete")
})

test("tabs show the selected panel and change it by key", () => {
  render(<Tabs label="Tasks" tabs={[{ id: "today", label: "Today", panel: "A" }, { id: "all", label: "All", panel: "B" }]} />)
  expect(screen.getByRole("tabpanel").textContent).toBe("A")
  fireEvent.click(screen.getByRole("tab", { name: "All" }))
  expect(screen.getByRole("tabpanel").textContent).toBe("B")
})

test("a select shows its value and a switch toggles", () => {
  render(<><Select label="Model" options={[{ id: "a", label: "Sonnet" }]} value="a" onChange={() => {}} /><Switch>Notify</Switch></>)
  expect(screen.getAllByText("Sonnet").length).toBeGreaterThan(0)
  const toggle = screen.getByRole("switch", { name: "Notify" }) as HTMLInputElement
  fireEvent.click(toggle)
  expect(toggle.checked).toBe(true)
})

test("an agent's colour is its named hue's token, its own hex, or the position's hue", () => {
  expect(hueColor("aqua")).toBe("var(--color-agent-2)")
  expect(hueColor("#12ab34")).toBe("#12ab34")
  expect(hueColor(null, 7)).toBe("var(--color-agent-2)")
  render(<AgentFace color="rose" label="Duda" />)
  expect(screen.getByRole("img", { name: "Duda" })).toBeTruthy()
})

test("icon buttons follow the control scale and keep explicit icon overrides", () => {
  const view = render(<IconButton icon={Plus} label="Add" />)
  const icon = () => screen.getByRole("button", { name: "Add" }).querySelector("svg")!
  expect(icon().getAttribute("width")).toBe("16")
  view.rerender(<IconButton icon={Plus} size="md" label="Add" />)
  expect(icon().getAttribute("width")).toBe("20")
  view.rerender(<IconButton icon={Plus} size="lg" label="Add" />)
  expect(icon().getAttribute("width")).toBe("24")
  view.rerender(<IconButton icon={Plus} iconSize={16} size="md" label="Add" />)
  expect(icon().getAttribute("width")).toBe("16")
})

test("a Select with marks: the face leads the row, the role is under the name, and only the chosen one is checked", () => {
  render(<Select label="Who" value="a" onChange={() => {}} options={[{ id: "a", label: "Duda", hint: "Customers", mark: <i /> }, { id: "b", label: "Duda", hint: "Planning", mark: <i /> }]} />)
  fireEvent.click(screen.getByRole("button"))
  const [first, second] = screen.getAllByRole("option")
  expect(second!.textContent).toBe("DudaPlanning")
  expect(first!.querySelectorAll(".zr-menu-check").length).toBe(1)
  expect(second!.querySelectorAll(".zr-menu-check, .zr-menu-lead").length).toBe(0)
})
