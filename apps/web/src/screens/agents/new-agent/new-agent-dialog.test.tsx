import { EngineError } from "@zorel/client"
import { setLocale } from "@zorel/i18n"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const calls: Array<[string, ...unknown[]]> = []
let failOnce = ""
let draft: (input: unknown) => Promise<unknown> = async () => ({ agents: [] })
const drafted = { name: "Lupa", title: "Code reviewer", description: "Reads PRs.", instructions: "Review every PR.", model: "claude-cli/sonnet", effort: null, access: "workspace", permissions: { web: true, browser: false, grants: {}, always: [] }, reason: "" }

vi.mock("../../../engine", () => ({
  engine: {
    agents: {
      models: async () => [{ id: "claude-cli/sonnet", provider: "claude-cli", kind: "subscription", available: true, hint: "", name: "Sonnet" }],
      connectors: async () => [],
      chats: async () => [{ id: "c1", title: "Launch", projectId: null, parentId: null, agentIds: ["Gus"] }],
      draft: (input: unknown) => (calls.push(["draft", input]), draft(input)),
      createTeam: async (body: unknown) => { calls.push(["createTeam", body]) },
      create: async (body: { name: string }) => {
        calls.push(["create", body])
        if (body.name === failOnce) { failOnce = ""; throw new Error("Failed") }
        return { id: "new" + calls.filter(([type]) => type === "create").length }
      }
    },
    composer: { models: async () => [], accounts: async () => [] },
    panels: { setTeam: async (...args: unknown[]) => { calls.push(["setTeam", ...args]) } },
    projects: { list: async () => [], update: async () => {} }
  }
}))

import { NewAgentDialog, type Place } from "./new-agent-dialog"
import { NewAgentHost, useOpenNewAgent } from "./new-agent-host"
import { ReviewList } from "./review-list"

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
  failOnce = ""
  onClose.mockReset()
  draft = async () => ({ agents: [drafted] })
})
afterEach(cleanup)

test("From scratch stays available in the header when filtering or searching", async () => {
  open()
  const scratch = () => screen.getByTestId("scratch")
  expect(scratch().closest("[data-nav]")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: /^Customers/ }))
  fireEvent.change(screen.getByLabelText("Search templates"), { target: { value: "review" } })
  expect(scratch()).toBeTruthy()
})

test("the review shows the access level for each connected tool", () => {
  render(<ReviewList items={[{
    id: 1, fields: { name: "Lupa", title: "", description: "Reviews PRs", instructions: "", model: "", effort: null, access: "workspace", web: false, browser: false, grants: { mail: "read" } },
    color: "aqua", selected: true, addToPlace: false
  }]} project={undefined} teamName={null} onTeamName={() => {}} busy={false} place={undefined} onChange={() => {}} onEdit={() => {}} onAdd={() => {}} onSubmit={() => {}} error={null} connectorNames={{ mail: "Mail" }} />)
  expect(screen.getByText("Review permissions for connected tools. Mail: Read")).toBeTruthy()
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
  fireEvent.click(screen.getByRole("button", { name: "Fill with AI" }))
  const prompt = screen.getByLabelText("What it should do")
  fireEvent.change(prompt, { target: { value: "Review my PRs" } })
  await waitFor(() => expect(screen.getByRole("button", { name: "Fill in" }).hasAttribute("disabled")).toBe(false))
  fireEvent.keyDown(prompt, { key: "Enter" })
  await waitFor(() => expect((screen.getByLabelText("Role") as HTMLInputElement).value).toBe("Code reviewer"))
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Ana")
  expect(calls.find((c) => c[0] === "draft")?.[1]).toMatchObject({ request: "Review my PRs", locked: { name: "Ana" } })
  expect(screen.getAllByText("From the draft").length).toBeGreaterThan(0)
  expect(await screen.findByRole("button", { name: "Redo draft" })).toBeTruthy()
})

test("creating by hand works while the draft route fails; a failed draft keeps the text and retries", async () => {
  draft = async () => { throw new EngineError("draft failed", { _tag: "DraftFailed", message: "provider error", reason: "billing" }) }
  open()
  fireEvent.click(screen.getByTestId("scratch"))
  fireEvent.click(screen.getByRole("button", { name: "Fill with AI" }))
  const prompt = screen.getByLabelText("What it should do")
  fireEvent.change(prompt, { target: { value: "Plan my week" } })
  const fill = screen.getByRole("button", { name: "Fill in" })
  await waitFor(() => expect(fill.hasAttribute("disabled")).toBe(false))
  fireEvent.click(fill)
  expect(await screen.findByText(/insufficient credits or a billing issue/)).toBeTruthy()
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

test("Back keeps separate manual and template edits until the dialog closes", () => {
  open()
  const scratch = () => fireEvent.click(screen.getByTestId("scratch"))
  const template = () => fireEvent.click(screen.getByTestId("template-code-reviewer"))
  const name = () => screen.getByLabelText("Name") as HTMLInputElement
  const back = () => fireEvent.click(screen.getByRole("button", { name: "Back" }))
  scratch()
  expect(screen.queryByLabelText("What it should do")).toBeNull()
  fireEvent.change(name(), { target: { value: "Sol" } })
  back()
  template()
  expect(name().value).toBe("Ada")
  fireEvent.change(name(), { target: { value: "Ada 2" } })
  back()
  scratch()
  expect(name().value).toBe("Sol")
  back()
  template()
  expect(name().value).toBe("Ada 2")
})

test("a template exposes the instructions and submits the access and tools selected in the form", async () => {
  open()
  fireEvent.click(screen.getByTestId("template-code-reviewer"))
  expect(screen.queryByRole("slider")).toBeNull()
  expect(screen.getByLabelText("Full instructions")).toBeTruthy()
  fireEvent.click(screen.getByRole("radio", { name: /Always asks/ }))
  const web = screen.getByRole("switch", { name: "Web search" }) as HTMLInputElement
  const initial = web.checked
  fireEvent.click(web)
  expect(web.checked).toBe(!initial)
  const create = screen.getByRole("button", { name: "Create Ada" })
  await waitFor(() => expect(create.hasAttribute("disabled")).toBe(false))
  fireEvent.click(create)
  await waitFor(() => expect(calls.find(([key]) => key === "create")?.[1]).toMatchObject({ access: "ask", permissions: { web: !initial } }))
})

test("the template hue survives filtering, preview, renaming and creation", async () => {
  open()
  const hue = (element: Element) => element.querySelector<HTMLElement>(".zr-face")!.style.getPropertyValue("--hue")
  const cardOf = (id: string) => screen.getByTestId(id).closest("[data-catalog-card]")!
  const card = () => cardOf("template-developer")
  const original = hue(card())
  expect(original).not.toBe(hue(cardOf("template-code-reviewer")))
  fireEvent.change(screen.getByLabelText("Search templates"), { target: { value: "Teo" } })
  expect(hue(card())).toBe(original)
  fireEvent.click(screen.getByTestId("template-developer"))
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Alex" } })
  expect(hue(screen.getByRole("dialog"))).toBe(original)
  const create = screen.getByRole("button", { name: "Create Alex" })
  await waitFor(() => expect(create.hasAttribute("disabled")).toBe(false))
  fireEvent.click(create)
  await waitFor(() => expect(calls.find(([key]) => key === "create")?.[1]).toMatchObject({ name: "Alex", color: "aqua" }))
})

const clickButton = (name: string) => fireEvent.click(screen.getByRole("button", { name }))
async function suggestions() {
  draft = async () => ({ agents: [drafted, { ...drafted, name: "Bia", title: "Writer" }] })
  open()
  clickButton("Create with AI")
  fireEvent.change(screen.getByLabelText("What work would you like to delegate?"), { target: { value: "Review and document code" } })
  const generate = screen.getByRole("button", { name: "Suggest agents" })
  await waitFor(() => expect(generate.hasAttribute("disabled")).toBe(false))
  fireEvent.click(generate)
  await screen.findByRole("checkbox", { name: "Select Bia" })
  expect(calls.some(([type]) => type === "create")).toBe(false)
}

test("AI shows all candidates and creates only the edited selection", async () => {
  await suggestions()
  fireEvent.click(screen.getByLabelText("Select Bia"))
  fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[1]!)
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Bea" } })
  clickButton("Save changes")
  clickButton("Create 1 agent")
  await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/agents/new1"))
  expect(calls.filter(([type]) => type === "create")).toEqual([["create", expect.objectContaining({ name: "Bea" })]])
})

test("creating a named team retries only the unsuccessful agent", async () => {
  await suggestions()
  fireEvent.click(screen.getByLabelText("Select Lupa"))
  fireEvent.click(screen.getByLabelText("Select Bia"))
  fireEvent.click(screen.getByRole("switch", { name: "Save as a team" }))
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Quality" } })
  failOnce = "Bia"
  clickButton("Create team")
  await screen.findByRole("alert")
  expect(calls.some(([type]) => type === "createTeam")).toBe(false)
  clickButton("Create team")
  await waitFor(() => expect(calls).toContainEqual(["createTeam", { name: "Quality", projectId: null, agentIds: ["new1", "new3"] }]))
  expect(calls.filter(([type, body]) => type === "create" && (body as { name: string }).name === "Lupa")).toHaveLength(1)
})

test("manual creation can collect multiple independent agents without creating a team", async () => {
  open()
  fireEvent.click(screen.getByTestId("scratch"))
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Leo" } })
  fireEvent.change(screen.getByLabelText("What it does"), { target: { value: "Plan" } })
  fireEvent.click(await screen.findByRole("button", { name: "Add another" }))
  fireEvent.click(screen.getByTestId("template-code-reviewer"))
  clickButton("Add to list")
  expect(calls).toHaveLength(0)
  clickButton("Create 2 agents")
  await waitFor(() => expect(calls.filter(([type]) => type === "create")).toHaveLength(2))
  expect(calls.some(([type]) => type === "createTeam")).toBe(false)
})

function Launcher() {
  const openAgent = useOpenNewAgent()
  return <><button type="button" onClick={() => openAgent()}>Launch</button><NewAgentHost /></>
}

test("reopening the same agent dialog starts with a fresh template list", async () => {
  render(<MemoryRouter><Launcher /></MemoryRouter>)
  const launch = screen.getByText("Launch")
  fireEvent.click(launch)
  fireEvent.click(await screen.findByTestId("scratch"))
  expect(screen.getByLabelText("Name")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Close" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  fireEvent.click(launch)
  expect(await screen.findByLabelText("Search templates")).toBeTruthy()
})
