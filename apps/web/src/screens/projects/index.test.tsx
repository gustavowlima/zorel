import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { EngineError } from "@zorel/client"

const agent = (id: string, over: Record<string, unknown> = {}) => ({ id, name: id, title: "Helper", description: "", instructions: "", model: "claude-cli/sonnet", accountId: null, effort: null, failover: [], access: "workspace", permissions: { web: true, browser: true, grants: {}, always: [] }, archivedAt: null, tokenBudget: null, budgetPeriod: "month", replyTokens: null, memory: "ask", knowledge: "read", createdAt: 0, ...over })
const project = (over: Record<string, unknown> = {}) => ({ id: "p1", name: "Atlas", brief: "Ship it", path: "/work/atlas", agentIds: [], teamIds: [], sharedBrowser: false, createdAt: 0, ...over })
const server = (id: string, projectId: string | null) => ({ id, projectId, name: id, command: "npx", args: ["-y", "docs"], url: "", envKeys: [], mode: "approve", auth: "none", enabled: true, createdAt: 0 })

const api = vi.hoisted(() => ({ repository: vi.fn(async (): Promise<{ url: string | null }> => ({ url: null })), list: vi.fn(), agents: vi.fn(), teams: vi.fn(), chats: vi.fn(), statuses: vi.fn(), update: vi.fn(), connectors: vi.fn(), addConnector: vi.fn(), patchConnector: vi.fn(), removeConnector: vi.fn(), testConnector: vi.fn(), signInConnector: vi.fn(), team: vi.fn(), projectMembers: vi.fn(), setMember: vi.fn() }))
const extra = vi.hoisted(() => ({ days: vi.fn(), memories: vi.fn(), files: vi.fn() }))
vi.mock("../../engine", () => ({ engine: { projects: api, workspaces: { repositories: async () => ({ git: "ready", repositories: [] }) }, usage: { days: extra.days }, chats: { memories: extra.memories }, artifacts: { list: extra.files }, changes: () => () => {} } }))

const show = async (path = "/p1") => {
  const { default: Projects } = await import("./index")
  const { Route, Routes } = await import("react-router")
  render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/*" element={<Projects />} /></Routes></MemoryRouter>)
}
const open = async (path: string) => {
  const { default: Projects } = await import("./index")
  const { Route, Routes } = await import("react-router")
  render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/projects/*" element={<Projects />} /></Routes></MemoryRouter>)
}

beforeEach(() => {
  api.list.mockResolvedValue([project()])
  api.agents.mockResolvedValue([])
  api.teams.mockResolvedValue([])
  api.chats.mockResolvedValue([])
  api.statuses.mockReturnValue(() => {})
  extra.days.mockResolvedValue([])
  extra.memories.mockResolvedValue([])
  extra.files.mockResolvedValue([])
  api.connectors.mockResolvedValue([])
  api.team.mockRejectedValue(new Error("404"))
  api.projectMembers.mockRejectedValue(new Error("404"))
  api.update.mockResolvedValue(project())
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

test("the list shows each project, and none says what projects are", async () => {
  await open("/projects")
  expect(await screen.findByRole("button", { name: /^Atlas ?No chats yet · \/work\/atlas$/ })).toBeTruthy()
  cleanup()
  api.agents.mockResolvedValue([agent("ana")])
  api.list.mockResolvedValue([project({ agentIds: ["ana"], path: null })])
  api.chats.mockResolvedValue([{ id: "c1", projectId: "p1", parentId: null, title: "Launch", createdAt: 1 }, { id: "c2", projectId: "p1", parentId: "c1", title: "A task", createdAt: 2 }])
  await open("/projects")
  expect(await screen.findByRole("button", { name: /^Atlas ?1 chat · 1 agent$/ })).toBeTruthy()
  cleanup()
  api.list.mockResolvedValue([])
  await open("/projects")
  expect(await screen.findByText("No projects yet")).toBeTruthy()
})

test("the empty list offers New project, which opens the dialog that adds one", async () => {
  api.list.mockResolvedValue([])
  await open("/projects")
  fireEvent.click(await screen.findByRole("button", { name: "New project" }))
  expect(await screen.findByRole("heading", { name: "New project" })).toBeTruthy()
})

test("the project says which repository it follows", async () => {
  api.repository.mockResolvedValueOnce({ url: "https://github.com/me/app" })
  await show()
  expect((await screen.findByRole("link", { name: "github.com/me/app" })).getAttribute("href")).toBe("https://github.com/me/app")
})

test("a project's page loads, fails with Try again, and says when the project is gone", async () => {
  api.list.mockRejectedValueOnce(new Error("down"))
  await show()
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }))
  expect(await screen.findByRole("heading", { name: "Atlas" })).toBeTruthy()
  cleanup()
  await show("/nope")
  expect(await screen.findByText("Not found")).toBeTruthy()
})

test("the overview shows eight faces and '+1 more' opens the Agents tab", async () => {
  const ids = Array.from({ length: 9 }, (_, i) => `a${i + 1}`)
  api.agents.mockResolvedValue(ids.map((id) => agent(id)))
  api.list.mockResolvedValue([project({ agentIds: ids })]) // its crew (spec 041)
  await show()
  await screen.findByRole("heading", { name: "Atlas" })
  for (let i = 1; i <= 8; i++) expect(screen.getByRole("button", { name: `a${i}` })).toBeTruthy()
  expect(screen.queryByRole("button", { name: "a9" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "+1 more" }))
  expect(await screen.findByText("Agents in this project")).toBeTruthy()
  expect(screen.getByRole("button", { name: /^a9/ })).toBeTruthy()
})

test("the chats are the project's own, newest first, and a live one says what it is doing", async () => {
  api.agents.mockResolvedValue([agent("ana")])
  api.chats.mockResolvedValue([
    { id: "c1", projectId: "p1", parentId: null, title: "Older", createdAt: 1 },
    { id: "c2", projectId: "p1", parentId: null, title: "", createdAt: 2 },
    { id: "c3", projectId: "q", parentId: null, title: "Elsewhere", createdAt: 3 },
    { id: "c4", projectId: "p1", parentId: "c1", title: "A task", createdAt: 4 }
  ])
  api.statuses.mockImplementation((onItem: (s: unknown) => void) => {
    onItem({ chatId: "c2", state: "running", agentId: "ana", label: "", unread: false, updatedAt: 0 })
    return () => {}
  })
  await show()
  await screen.findByText("ana is working")
  const chats = [screen.getByRole("button", { name: /^New chat ?ana is working/ }), screen.getByRole("button", { name: /^Older/ })]
  expect(chats[0]!.compareDocumentPosition(chats[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.queryByText("Elsewhere")).toBeNull()
  expect(screen.queryByText("A task")).toBeNull()
  expect(await screen.findByText("ana is working")).toBeTruthy()
})

test("a project with no chats says so", async () => {
  await show()
  expect(await screen.findByText(/No chats yet/)).toBeTruthy()
})

test("saving sends the changed fields, and a refused folder says why", async () => {
  await show()
  expect(await screen.findByText("Ship it")).toBeTruthy() // read first
  fireEvent.click(screen.getByRole("button", { name: "Edit" }))
  const name = await screen.findByLabelText("Name")
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull()
  fireEvent.change(name, { target: { value: "Atlas 2" } })
  expect(screen.getByText("Unsaved changes")).toBeTruthy()
  api.update.mockRejectedValueOnce(new EngineError("refused", { reason: "missing" }))
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  expect(await screen.findByText("That folder doesn't exist.")).toBeTruthy()
  api.update.mockResolvedValueOnce(project({ name: "Atlas 2" }))
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await waitFor(() => expect(api.update).toHaveBeenLastCalledWith("p1", { name: "Atlas 2", brief: "Ship it", path: "/work/atlas" }))
  // Saved: back to reading; editing again, Cancel puts the saved name back.
  fireEvent.click(await screen.findByRole("button", { name: "Edit" }))
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Atlas 3" } })
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
  fireEvent.click(await screen.findByRole("button", { name: "Edit" }))
  await waitFor(() => expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Atlas"))
})

test("an added global agent is listed on the Agents tab with its menu, and a deleted id does not fill the list", async () => {
  const ids = [...Array.from({ length: 7 }, (_, i) => `gone${i}`), "g1"]
  api.list.mockResolvedValue([project({ agentIds: ids })])
  api.agents.mockResolvedValue([agent("g1")])
  await show()
  fireEvent.click(await screen.findByRole("tab", { name: "Agents" }))
  expect(await screen.findByRole("button", { name: /^g1/ })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Actions for g1" })).toBeTruthy()
  expect(screen.queryByText(/at most 8 added agents/)).toBeNull()
})

test("inviting agents adds the ticked ones to the project, together", async () => {
  api.list.mockResolvedValue([project({ agentIds: ["g1"] })])
  api.agents.mockResolvedValue(["g1", "ana", "rex", "bia"].map((id) => agent(id)))
  await show()
  fireEvent.click(await screen.findByRole("tab", { name: "Agents" }))
  fireEvent.click(await screen.findByRole("button", { name: "Invite agent" }))
  expect(screen.queryByRole("checkbox", { name: /g1/ })).toBeNull() // already in it
  fireEvent.click(await screen.findByRole("checkbox", { name: /ana/ }))
  fireEvent.click(screen.getByRole("checkbox", { name: /bia/ }))
  fireEvent.click(screen.getByRole("button", { name: "Invite" }))
  await waitFor(() => expect(api.update).toHaveBeenCalledWith("p1", { agentIds: ["g1", "ana", "bia"] }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
})

test("a project that already adds eight agents says it is full", async () => {
  const ids = Array.from({ length: 8 }, (_, i) => `g${i}`)
  api.list.mockResolvedValue([project({ agentIds: ids })])
  api.agents.mockResolvedValue(ids.map((id) => agent(id)))
  await show()
  fireEvent.click(await screen.findByRole("tab", { name: "Agents" }))
  expect(await screen.findByText(/at most 8 added agents/)).toBeTruthy()
})

test("the Tools tab shows the empty state with Add, then this project's connectors but not a global one", async () => {
  await show()
  fireEvent.click(await screen.findByRole("tab", { name: "Connectors" }))
  expect(await screen.findByTestId("project-tools-empty")).toBeTruthy()
  cleanup()
  api.connectors.mockResolvedValue([server("docs", "p1"), server("github", null)])
  await show()
  fireEvent.click(await screen.findByRole("tab", { name: "Connectors" }))
  expect(await screen.findByTestId("project-tool-docs")).toBeTruthy()
  expect(screen.queryByTestId("project-tool-github")).toBeNull()
})

test("before the answer nothing reads as empty, and a failed read offers Try again", async () => {
  api.connectors.mockRejectedValueOnce(new Error("down"))
  await show()
  fireEvent.click(await screen.findByRole("tab", { name: "Connectors" }))
  expect(screen.queryByTestId("project-tools-empty")).toBeNull()
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }))
  expect(await screen.findByTestId("project-tools-empty")).toBeTruthy()
})

test("Remove asks first and removes only on confirm; Test lists the tools, and a read-only server hides the ones that write", async () => {
  api.connectors.mockResolvedValue([{ ...server("docs", "p1"), mode: "read" }])
  api.testConnector.mockResolvedValue({ tools: [{ name: "search", description: "Finds", cls: "read" }, { name: "edit", description: "Writes", cls: "write" }], error: null })
  api.removeConnector.mockResolvedValue(undefined)
  await show()
  fireEvent.click(await screen.findByRole("tab", { name: "Connectors" }))
  const row = await screen.findByTestId("project-tool-docs")
  fireEvent.click(within(row).getByRole("button", { name: "Test" }))
  expect(await within(row).findByText("edit")).toBeTruthy()
  expect(within(row).getAllByText("Hidden in read-only mode").length).toBe(1)
  fireEvent.click(within(row).getByRole("button", { name: "Remove" }))
  const dialog = await screen.findByRole("dialog", { name: "Remove docs?" })
  expect(api.removeConnector).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }))
  await waitFor(() => expect(api.removeConnector).toHaveBeenCalledWith("docs"))
})

test("Add opens the dialog and creates the connector in this project", async () => {
  api.addConnector.mockResolvedValue(server("new", "p1"))
  await show()
  fireEvent.click(await screen.findByRole("tab", { name: "Connectors" }))
  fireEvent.click(await screen.findByRole("button", { name: "Add connector" }))
  const dialog = await screen.findByRole("dialog", { name: "Add connector" })
  fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "docs" } })
  fireEvent.change(within(dialog).getByLabelText("Command"), { target: { value: "npx -y docs" } })
  fireEvent.click(within(dialog).getByRole("button", { name: "Add connector" }))
  await waitFor(() => expect(api.addConnector).toHaveBeenCalledWith(expect.objectContaining({ projectId: "p1", name: "docs", command: "npx", args: ["-y", "docs"] })))
})

test("on a team server, who belongs is shown and an admin adds and removes a member", async () => {
  api.team.mockResolvedValue({ me: { role: "admin" }, members: [{ userId: "u1", name: "Bruna", role: "member" }, { userId: "u2", name: "Caio", role: "owner" }] })
  api.projectMembers.mockResolvedValue({ members: [] })
  api.setMember.mockResolvedValue({})
  await show()
  expect(await screen.findByText("People")).toBeTruthy()
  expect(screen.getByText(/sees every project/)).toBeTruthy()
  expect(screen.queryByText("Bruna")).toBeNull() // not in it yet
  api.projectMembers.mockResolvedValue({ members: ["u1"] })
  fireEvent.click(screen.getByRole("button", { name: "Add" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Bruna" }))
  await waitFor(() => expect(api.setMember).toHaveBeenCalledWith("p1", "u1", true))
  fireEvent.click(await screen.findByRole("button", { name: "Actions for Bruna" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Remove from project" }))
  await waitFor(() => expect(api.setMember).toHaveBeenCalledWith("p1", "u1", false))
})

test("the Memory tab lists what this project's agents kept and links to the Memory screen", async () => {
  extra.memories.mockResolvedValue([
    { id: "m1", scope: "project:p1", kind: "fact", title: "", text: "Deploys go out on Fridays", state: "active", origin: "auto", chatId: null },
    { id: "m2", scope: "project:other", kind: "fact", title: "", text: "Not here", state: "active", origin: "auto", chatId: null }
  ])
  await show()
  fireEvent.click(await screen.findByRole("tab", { name: /memory|memória/i }))
  expect(await screen.findByText("Deploys go out on Fridays")).toBeTruthy()
  expect(screen.queryByText("Not here")).toBeNull()
})

const rowsInOrder = (...titles: RegExp[]) => {
  const rows = titles.map((name) => screen.getByRole("button", { name }))
  for (let i = 1; i < rows.length; i++) expect(rows[i - 1]!.compareDocumentPosition(rows[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
}

test("the Overview lists the chats that need the person first", async () => {
  api.chats.mockResolvedValue([{ id: "c1", projectId: "p1", parentId: null, title: "Old one", createdAt: 3 }, { id: "c2", projectId: "p1", parentId: null, title: "Waiting one", createdAt: 2 }])
  api.statuses.mockImplementation((on: (s: unknown) => void) => {
    on({ chatId: "c2", state: "waiting", agentId: null, label: "", unread: false, updatedAt: 0 })
    return () => {}
  })
  await show()
  expect(await screen.findByText("1 waiting for you")).toBeTruthy()
  rowsInOrder(/^Waiting one/, /^Old one/)
})

test("a task waiting for you puts its parent chat first", async () => {
  api.chats.mockResolvedValue([{ id: "c1", projectId: "p1", parentId: null, title: "Parent", createdAt: 1 }, { id: "t1", projectId: "p1", parentId: "c1", title: "Task", createdAt: 2 }, { id: "c2", projectId: "p1", parentId: null, title: "Other", createdAt: 3 }])
  api.statuses.mockImplementation((on: (s: unknown) => void) => {
    on({ chatId: "t1", state: "waiting", agentId: null, label: "", unread: false, updatedAt: 0 })
    return () => {}
  })
  await show()
  expect(await screen.findByText("1 waiting for you")).toBeTruthy()
  rowsInOrder(/^Parent/, /^Other/)
  expect(screen.queryByText("Task")).toBeNull()
})

test("the latest files of the project are listed", async () => {
  extra.files.mockResolvedValue([{ id: "f1", kind: "sheet", title: "Freight", excerpt: "", ownerType: "person", ownerId: "u", updatedAt: 1 }])
  await show()
  expect(await screen.findByRole("button", { name: /^Freight ?Spreadsheet/ })).toBeTruthy()
  expect(extra.files).toHaveBeenCalledWith(expect.objectContaining({ project: "p1", trashed: false }))
})
