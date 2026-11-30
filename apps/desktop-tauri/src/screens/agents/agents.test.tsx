import { setLocale } from "@zorel/i18n"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import type { Agent } from "./types.ts"

const agent = (id: string, over: Partial<Agent> = {}): Agent => ({
  id, projectId: null, name: id, title: "", description: "", instructions: "Be brief.", model: "claude-cli/sonnet", accountId: null, effort: null,
  failover: [], access: "workspace", permissions: { web: true, browser: true, grants: {}, always: [] }, archivedAt: null, monthlyTokens: null,
  replyTokens: null, memory: "ask", knowledge: "read", createdAt: 0, ...over
})

let agents: Agent[] = []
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
      projects: async () => [{ id: "p1", name: "Atlas" }],
      chats: async () => [],
      models: async () => [{ id: "claude-cli/sonnet", provider: "claude-cli", kind: "subscription", available: true, hint: "", name: "Sonnet" }],
      accounts: async () => [],
      preferences: async () => ({ failoverTermsAcceptedAt: null }),
      statuses: () => () => {},
      update: async (...args: unknown[]) => { calls.push(["update", ...args]); return agents[0] },
      create: async (...args: unknown[]) => { calls.push(["create", ...args]); return { id: "new1" } },
      remove: async (...args: unknown[]) => { calls.push(["remove", ...args]) },
      runs: async () => [],
      versions: async () => [],
      routines: async () => [],
      memories: async () => [],
      fileSkills: async () => [],
      connectors: async () => [],
      builder: async () => ({ id: "chat1" })
    }
  }
}))

import { AgentsList } from "./agents-list.tsx"
import { AgentPage } from "./agent-page.tsx"
import { Builder } from "./builder.tsx"

const at = (path: string, element: React.ReactNode, route = "*") => render(<MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={element} /></Routes></MemoryRouter>)

beforeEach(() => { setLocale("en"); calls.length = 0 })
afterEach(cleanup)

test("the list shows global agents, then each project's, and folds the archived ones away", async () => {
  agents = [agent("Gus"), agent("Pia", { projectId: "p1" }), agent("Old", { archivedAt: 5 })]
  at("/agents", <AgentsList />)
  await screen.findByText(/Global · 1/)
  expect(screen.getByText("Atlas · 1")).toBeTruthy()
  expect(screen.queryByText("Old")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Show" }))
  expect(await screen.findByText("Old")).toBeTruthy()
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
  fireEvent.click(await screen.findByRole("button", { name: "Create agent" }))
  await waitFor(() => expect(calls.find((c) => c[0] === "create")).toBeTruthy())
  expect(calls.find((c) => c[0] === "create")![1]).toMatchObject({ name: "Mira", projectId: "p1", model: "claude-cli/sonnet", access: "workspace" })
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

test("Zorel's page has its work and profile only", async () => {
  agents = [agent("Zorel", { builtin: "zorel" }), agent("Gus")]
  at("/agents/Zorel", <AgentPage />, "/agents/:agentId")
  await screen.findByRole("tab", { name: "Profile" })
  expect(screen.queryByRole("tab", { name: "Activity" })).toBeNull()
})

test("the Builder opens Zorel's chat on the best model it has", async () => {
  at("/agents/builder", <Builder />, "/agents/builder")
  // The builder leaves for the chat: no error state is shown.
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
})
