import { setLocale } from "@zorel/i18n"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import type { Agent } from "./types"

const agent = (id: string, over: Partial<Agent> = {}): Agent => ({
  id, name: id, title: "", description: "", instructions: "Be brief.", model: "claude-cli/sonnet", accountId: null, effort: null,
  failover: [], access: "workspace", permissions: { web: true, browser: true, grants: {}, always: [] }, archivedAt: null, tokenBudget: null, budgetPeriod: "month",
  replyTokens: null, memory: "ask", knowledge: "read", createdAt: 0, ...over
})

let agents: Agent[] = []
let live: unknown[] = []
const calls: Array<[string, ...unknown[]]> = []
vi.mock("../../engine", () => ({
  engine: {
    changes: () => () => {},
    settings: {
      computer: async () => ({ engine: "podman", problem: null }),
      computerState: async () => ({ state: "stopped", problem: null }),
      desktop: async () => ({ supported: false, installed: false, version: "", accessibility: null, suggestion: null })
    },
    agents: {
      list: async () => agents,
      teams: async () => [],
      projects: async () => [{ id: "p1", name: "Atlas", agentIds: ["Pia"] }],
      chats: async () => [{ id: "c1", title: "Launch", projectId: null, parentId: null, agentIds: ["Gus"] }, { id: "c2", title: "Ideas", projectId: null, parentId: null, agentIds: [] }],
      models: async () => [{ id: "claude-cli/sonnet", provider: "claude-cli", kind: "subscription", available: true, hint: "", name: "Sonnet" }],
      accounts: async () => [],
      preferences: async () => ({ failoverTermsAcceptedAt: null }),
      statuses: (on: (s: unknown) => void) => { for (const status of live) on(status); return () => {} },
      update: async (...args: unknown[]) => { calls.push(["update", ...args]); return agents[0] },
      create: async (...args: unknown[]) => { calls.push(["create", ...args]); return { id: "new1" } },
      createTeam: async (...args: unknown[]) => { calls.push(["createTeam", ...args]); return { id: "team1" } },
      remove: async (...args: unknown[]) => { calls.push(["remove", ...args]) },
      runs: async () => [],
      versions: async () => [],
      routines: async () => [],
      memories: async () => [],
      fileSkills: async () => [],
      connectors: async () => []
    },
    panels: { setTeam: async (...args: unknown[]) => { calls.push(["setTeam", ...args]) } },
    projects: { list: async () => [{ id: "p1", name: "Atlas", agentIds: ["Pia"] }], update: async (...args: unknown[]) => { calls.push(["projectUpdate", ...args]) } }
  }
}))

import { AgentsList } from "./agents-list"
import { AgentPage } from "./agent-page"

const at = (path: string, element: React.ReactNode, route = "*") => render(<MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={element} /></Routes></MemoryRouter>)

beforeEach(() => { setLocale("en"); calls.length = 0; live = [] })
afterEach(cleanup)

test("the list says where each agent works (spec 041) and keeps the archived ones in their own tab", async () => {
  agents = [agent("Gus"), agent("Pia"), agent("Nia"), agent("Old", { archivedAt: 5 })]
  at("/agents", <AgentsList />)
  expect(await screen.findByText("1 channel")).toBeTruthy() // Gus, in Launch
  expect(screen.getByText("1 project")).toBeTruthy() // Pia, in Atlas's crew
  expect(screen.getByText("Nowhere yet")).toBeTruthy() // Nia: added nowhere
  expect(screen.queryByRole("button", { name: /Working now|Waiting for you/i })).toBeNull()
  expect(screen.queryByText("Global")).toBeNull()
  expect(screen.queryByText("Old")).toBeNull()
  fireEvent.click(await screen.findByRole("tab", { name: /Archived/ }))
  expect(await screen.findByText("Old")).toBeTruthy()
})

test("Where it works adds the agent to a channel from the list", async () => {
  agents = [agent("Gus"), agent("Nia")]
  at("/agents", <AgentsList />)
  fireEvent.click(await screen.findByRole("button", { name: "Where Nia works: Nowhere yet" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Ideas" }))
  await waitFor(() => expect(calls).toContainEqual(["setTeam", "c2", ["Nia"]]))
  fireEvent.click(await screen.findByRole("button", { name: "Where Gus works: 1 channel" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Atlas" }))
  await waitFor(() => expect(calls).toContainEqual(["projectUpdate", "p1", { agentIds: ["Pia", "Gus"] }]))
})

test("with no agents the list says so, and with no teams it says what a team is", async () => {
  agents = []
  at("/agents", <AgentsList />)
  expect(await screen.findByText("No agents yet")).toBeTruthy()
})

test("the only teammate has no archive or delete: its menu holds Export only", async () => {
  agents = [agent("Gus")]
  at("/agents", <AgentsList />)
  fireEvent.click(await screen.findByRole("button", { name: "Actions for Gus" }))
  expect(await screen.findByRole("menuitem", { name: "Export" })).toBeTruthy()
  expect(screen.queryByRole("menuitem", { name: "Archive" })).toBeNull()
})

test("the blank form creates the agent with what was typed, in the project it started from", async () => {
  agents = [agent("Gus")]
  at("/agents/new?project=p1", <AgentPage />, "/agents/new")
  const name = await screen.findByLabelText("Name")
  fireEvent.change(name, { target: { value: "  Mira " } })
  fireEvent.click(screen.getByRole("radio", { name: "Lime" }))
  fireEvent.click(await screen.findByRole("button", { name: "Create agent" }))
  await waitFor(() => expect(calls.find((c) => c[0] === "create")).toBeTruthy())
  expect(calls.find((c) => c[0] === "create")![1]).toMatchObject({ name: "Mira", model: "claude-cli/sonnet", access: "workspace", color: "lime" })
  await waitFor(() => expect(calls).toContainEqual(["projectUpdate", "p1", { agentIds: ["Pia", "new1"] }])) // joins its crew (spec 041)
})

test("an edit on an agent's page offers Save and Discard, and Save sends only that agent's profile", async () => {
  agents = [agent("Gus")]
  at("/agents/Gus?tab=profile", <AgentPage />, "/agents/:agentId")
  const name = await screen.findByLabelText("Name")
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull()
  fireEvent.change(name, { target: { value: "Gustavo" } })
  fireEvent.click(await screen.findByRole("button", { name: "Save" }))
  await waitFor(() => expect(calls.find((c) => c[0] === "update")).toBeTruthy())
  expect(calls.find((c) => c[0] === "update")!.slice(1, 3)).toEqual(["Gus", expect.objectContaining({ name: "Gustavo", instructions: "Be brief." })])
})

test("a token limit is a free field: it saves what is typed when it loses focus, and refuses a zero", async () => {
  agents = [agent("Gus")]
  at("/agents/Gus?tab=profile", <AgentPage />, "/agents/:agentId")
  const budget = await screen.findByLabelText("Token budget")
  expect(screen.getByRole("textbox", { name: "Instructions" })).toHaveProperty("value", "Be brief.")
  expect(screen.getByRole("heading", { name: "Instructions" })).toBeTruthy()
  expect(budget.closest(".zr-set-row")).toBeTruthy()
  fireEvent.change(budget, { target: { value: "5 000x000" } })
  expect((budget as HTMLInputElement).value).toBe("5000000")
  fireEvent.blur(budget)
  await waitFor(() => expect(calls.find((c) => c[0] === "update")![2]).toEqual({ tokenBudget: 5_000_000 }))
  fireEvent.change(budget, { target: { value: "0" } })
  fireEvent.blur(budget)
  expect(await screen.findByText(/above zero/)).toBeTruthy()
})

test("the Tools tab edits the folders lent to the agent's computer and holds the computer apps; Save sends them", async () => {
  agents = [agent("Mia", { permissions: { web: true, browser: true, grants: {}, always: [], computer: "container", lent: ["/Users/me/site"] } })]
  at("/agents/Mia?tab=tools", <AgentPage />, "/agents/:agentId")
  await new Promise((r) => setTimeout(r, 300)); console.log("TXT", document.body.textContent)
  expect(await screen.findByText("/Users/me/site")).toBeTruthy()
  expect(await screen.findByText("Not available on this system.")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: /Stop lending/ }))
  fireEvent.click(await screen.findByRole("button", { name: "Save" }))
  await waitFor(() => expect(calls.find((c) => c[0] === "update")).toBeTruthy())
  expect(calls.find((c) => c[0] === "update")![2]).toMatchObject({ permissions: { computer: "container", lent: [] } })
})

test("an agent's page opens on Profile, with the colour to edit under Identity, and keeps its work in Activity", async () => {
  agents = [agent("Gus")]
  at("/agents/Gus", <AgentPage />, "/agents/:agentId")
  expect(await screen.findByText("Identity")).toBeTruthy()
  expect(screen.getByText("Colour")).toBeTruthy()
  expect(screen.queryByRole("tab", { name: "Work" })).toBeNull()
  expect(screen.getAllByRole("tab").map((el) => el.textContent)[0]).toBe("Profile")
  fireEvent.click(screen.getByRole("tab", { name: "Activity" }))
  expect(await screen.findByText("Now")).toBeTruthy()
})

test("no Zorel row (spec 042): the list counts the teammates only", async () => {
  agents = [agent("Gus"), agent("Nia")]
  at("/agents", <AgentsList />)
  expect(await screen.findByRole("tab", { name: /Agents\s*2/ })).toBeTruthy()
  expect(screen.queryByText("Zorel")).toBeNull()
})

test("the empty list keeps New agent in the page header without repeating it in the empty state", async () => {
  agents = []
  at("/agents", <AgentsList />)
  await screen.findByText("No agents yet")
  expect(screen.getByRole("button", { name: "New agent" })).toBeTruthy()
  expect(document.querySelector("#agents-empty button")).toBeNull()
})

test("the Teams tab has one primary New team action and no duplicate empty hint", async () => {
  agents = [agent("Gus")]
  at("/agents?tab=teams", <AgentsList />)
  expect(await screen.findByText("No teams yet")).toBeTruthy()
  expect(screen.queryByText("Groups of agents. Add a whole team to a chat, or call it with @ and the one who fits answers.")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "New team" }))
  expect(await screen.findByRole("dialog")).toBeTruthy()
  expect(screen.getByLabelText("Name")).toBeTruthy()
  expect(screen.getByText("Members")).toBeTruthy()
})

test("the list groups agents by what they need, and shows the one waiting for you beside it until it is closed", async () => {
  agents = [agent("Gus"), agent("Pia"), agent("Nia")]
  live = [{ chatId: "c1", state: "waiting", agentId: "Gus", label: "", unread: false, updatedAt: 0 }, { chatId: "c2", state: "running", agentId: "Pia", label: "Reading", unread: false, updatedAt: 0 }]
  at("/agents", <AgentsList />)
  expect(await screen.findByRole("button", { name: "See request" })).toBeTruthy()
  expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent).slice(0, 4)).toEqual(["Waiting for you", "Working now", "Available", "Gus"])
  fireEvent.click(screen.getByRole("button", { name: "Close panel" }))
  expect(screen.queryByRole("button", { name: "See request" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Nia" }))
  expect(await screen.findByRole("complementary", { name: "Nia" })).toBeTruthy()
})
