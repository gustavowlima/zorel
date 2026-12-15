import { fireEvent, render, screen } from "@testing-library/react"
import { AgentFace, Button, Dialog, Field, IconButton, Menu, Select, Switch, Tabs, hueColor } from "@zorel/ui"
import { Plus } from "@zorel/icons"
import { expect, test, vi } from "vitest"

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
