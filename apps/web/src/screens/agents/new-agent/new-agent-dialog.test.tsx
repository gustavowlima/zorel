import { setLocale } from "@zorel/i18n"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const calls: Array<[string, ...unknown[]]> = []
let draft: (input: unknown) => Promise<unknown> = async () => ({ agents: [] })
const drafted = { name: "Lupa", title: "Code reviewer", description: "Reads PRs.", instructions: "Review every PR.", model: "claude-cli/sonnet", effort: null, access: "workspace", permissions: { web: true, browser: false, grants: {}, always: [] }, reason: "" }

vi.mock("../../../engine", () => ({
  engine: {
    agents: {
      models: async () => [{ id: "claude-cli/sonnet", provider: "claude-cli", kind: "subscription", available: true, hint: "", name: "Sonnet" }],
      connectors: async () => [],
      chats: async () => [{ id: "c1", title: "Launch", projectId: null, parentId: null, agentIds: ["Gus"] }],
      draft: (input: unknown) => (calls.push(["draft", input]), draft(input)),
      create: async (body: unknown) => (calls.push(["create", body]), { id: "new1" })
    },
    composer: { models: async () => [], accounts: async () => [] },
    panels: { setTeam: async (...args: unknown[]) => { calls.push(["setTeam", ...args]) } },
    projects: { list: async () => [], update: async () => {} }
  }
}))

import { NewAgentDialog, type Place } from "./new-agent-dialog.tsx"

const onClose = vi.fn()
function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>
}
const open = (place: Place | null = null) =>
  render(
    <MemoryRouter initialEntries={["/agents"]}>
      <Routes><Route path="*" element={<><NewAgentDialog place={place} onClose={onClose} /><Where /></>} /></Routes>
    </MemoryRouter>
  )
const firstCard = () => screen.getAllByRole("button").find((b) => b.hasAttribute("data-nav"))

beforeEach(() => {
  setLocale("en")
  calls.length = 0
  onClose.mockReset()
  draft = async () => ({ agents: [drafted] })
})
afterEach(cleanup)

test("From scratch is the one primary button, beside the search, whatever is filtered or searched", async () => {
  open()
  const scratch = () => screen.getByTestId("scratch")
  expect(scratch().closest("[data-nav]")).toBeNull()
  fireEvent.click(screen.getByRole("radio", { name: "Customers" }))
  fireEvent.change(screen.getByLabelText("Search templates"), { target: { value: "review" } })
  expect(scratch()).toBeTruthy()
})

test("a search with no template says so, and From scratch carries the text", async () => {
  open()
  fireEvent.change(screen.getByLabelText("Search templates"), { target: { value: "zebra keeper" } })
  expect(screen.getByText("No template for “zebra keeper”")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Create “zebra keeper” from scratch" }))
  expect((await screen.findByLabelText("What it should do") as HTMLTextAreaElement).value).toBe("zebra keeper")
})

test("a template opens the form prefilled; Back and Esc go back, Esc on browse closes", async () => {
  open()
  fireEvent.click(screen.getByTestId("template-code-reviewer"))
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Ada")
  expect((screen.getByLabelText("Role") as HTMLInputElement).value).toBe("Code reviewer")
  fireEvent.click(screen.getAllByRole("button", { name: "Back" })[0]!)
  expect(screen.getByLabelText("Search templates")).toBeTruthy()
  fireEvent.click(screen.getByTestId("template-code-reviewer"))
  fireEvent.keyDown(screen.getByLabelText("Name"), { key: "Escape" })
  expect(screen.getByLabelText("Search templates")).toBeTruthy()
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.keyDown(screen.getByLabelText("Search templates"), { key: "Escape" })
  await waitFor(() => expect(onClose).toHaveBeenCalled())
})

test("Create posts the template's values, adds it to the channel it was opened from, then opens it", async () => {
  open({ kind: "chat", id: "c1", name: "# Launch" })
  fireEvent.click(screen.getByTestId("template-code-reviewer"))
  expect(screen.getByRole("switch", { name: "Add to # Launch" })).toBeTruthy()
  const create = await screen.findByRole("button", { name: "Create Ada" })
  await waitFor(() => expect(create.hasAttribute("disabled")).toBe(false))
  fireEvent.click(create)
  await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/agents/new1"))
  expect(calls.find((c) => c[0] === "create")?.[1]).toMatchObject({ name: "Ada", title: "Code reviewer", access: "workspace", knowledge: "read", model: "claude-cli/sonnet" })
  expect(calls).toContainEqual(["setTeam", "c1", ["Gus", "new1"]])
})

test("a draft fills only the fields the person did not edit, and sends theirs as locked", async () => {
  open()
  fireEvent.click(screen.getByTestId("scratch"))
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ana" } })
  expect(screen.getByText("Yours")).toBeTruthy()
  const prompt = screen.getByLabelText("What it should do")
  fireEvent.change(prompt, { target: { value: "Review my PRs" } })
  fireEvent.keyDown(prompt, { key: "Enter" })
  await waitFor(() => expect((screen.getByLabelText("Role") as HTMLInputElement).value).toBe("Code reviewer"))
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Ana")
  expect(calls.find((c) => c[0] === "draft")?.[1]).toMatchObject({ request: "Review my PRs", locked: { name: "Ana" } })
  expect(screen.getAllByText("From the draft").length).toBeGreaterThan(0)
  expect(await screen.findByRole("button", { name: "Redo draft" })).toBeTruthy()
})

test("creating by hand works while the draft route fails; a failed draft keeps the text and retries", async () => {
  draft = async () => { throw new Error("404") }
  open()
  fireEvent.click(screen.getByTestId("scratch"))
  const prompt = screen.getByLabelText("What it should do")
  fireEvent.change(prompt, { target: { value: "Plan my week" } })
  fireEvent.click(screen.getByRole("button", { name: "Fill in" }))
  expect(await screen.findByText(/Couldn't fill in right now/)).toBeTruthy()
  expect((prompt as HTMLTextAreaElement).value).toBe("Plan my week")
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  await waitFor(() => expect(calls.filter((c) => c[0] === "draft")).toHaveLength(2))
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Otto" } })
  fireEvent.change(screen.getByLabelText("What it does"), { target: { value: "Plans the week." } })
  const create = screen.getByRole("button", { name: "Create Otto" })
  await waitFor(() => expect(create.hasAttribute("disabled")).toBe(false))
  fireEvent.click(create)
  await waitFor(() => expect(calls.find((c) => c[0] === "create")?.[1]).toMatchObject({ name: "Otto", instructions: "Plans the week." }))
})

test("keyboard: the search has the focus, ↓ enters the grid and moves card by card, ↑ comes back", async () => {
  open()
  const search = screen.getByLabelText("Search templates")
  expect(document.activeElement).toBe(search)
  fireEvent.keyDown(search, { key: "ArrowDown" })
  expect(document.activeElement).toBe(screen.getByTestId("template-code-reviewer"))
  fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" })
  expect(document.activeElement).not.toBe(screen.getByTestId("template-code-reviewer"))
  fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" })
  fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" })
  expect(document.activeElement).toBe(search)
  expect(within(screen.getByTestId("scratch")).getByText("From scratch")).toBeTruthy()
})
