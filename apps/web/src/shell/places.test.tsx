import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, expect, test, vi } from "vitest"
import { itemsQuery, NewWorkspaceDialog, PlaceSwitcher, type Places } from "./places"

setLocale("en")
afterEach(cleanup)

const places = (over: Partial<Places> = {}): Places => ({
  places: [
    { id: "local", name: "", kind: "workspace", color: "lavender" },
    { id: "work", name: "Work", kind: "workspace", color: "sky" },
    { id: "https://team", name: "Team", kind: "server", online: false }
  ],
  current: "local",
  switchTo: vi.fn(),
  ...over
})

test("the switcher names where you work, and picking another place switches to it", async () => {
  const p = places()
  render(<PlaceSwitcher folded={false} onNew={() => {}} places={p} />)
  fireEvent.click(screen.getByRole("button", { name: "Choose where to work" }))
  expect(await screen.findByRole("menuitem", { name: /Local · Open now/ })).toBeTruthy()
  expect(screen.getByRole("menuitem", { name: /Team · Not answering/ })).toBeTruthy()
  fireEvent.click(screen.getByRole("menuitem", { name: /Work · On this computer/ }))
  expect(p.switchTo).toHaveBeenCalledWith("work")
})

test("New workspace opens the dialog; Connect to a server is offered only when it can be", async () => {
  const onNew = vi.fn()
  render(<PlaceSwitcher folded onNew={onNew}places={places()} />)
  fireEvent.click(screen.getByRole("button", { name: "Choose where to work" }))
  expect(screen.queryByRole("menuitem", { name: "Connect to a server…" })).toBeNull()
  fireEvent.click(await screen.findByRole("menuitem", { name: "New workspace…" }))
  expect(onNew).toHaveBeenCalled()
})

test("a workspace needs a name; creating sends its name, colour, source and the items ticked", async () => {
  const create = vi.fn().mockResolvedValue(undefined)
  const onClose = vi.fn()
  render(<NewWorkspaceDialog onClose={onClose}places={places({ create })} />)
  fireEvent.click(screen.getByRole("button", { name: "Create workspace" }))
  expect((await screen.findByRole("alert")).textContent).toBe("Give the workspace a name.")
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: " Work " } })
  fireEvent.click(screen.getByRole("button", { name: "Create workspace" }))
  await waitFor(() => expect(onClose).toHaveBeenCalled())
  expect(create).toHaveBeenCalledWith({ name: "Work", color: "lavender", copyFrom: "local", items: ["agents", "skills", "connectors", "about", "settings"] })
})

test("without a way to create one yet, it says so instead of pretending", async () => {
  render(<NewWorkspaceDialog onClose={() => {}} places={places()} />)
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Work" } })
  fireEvent.click(screen.getByRole("button", { name: "Create workspace" }))
  expect((await screen.findByRole("alert")).textContent).toContain("not available in this build yet")
})

test("the engine's items query lists the kinds ticked, in order", () => {
  expect(itemsQuery(["settings", "agents"])).toBe("agents,settings")
})
