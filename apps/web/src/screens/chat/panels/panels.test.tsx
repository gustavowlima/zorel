// What the panels show and what a click sends, against a fake engine (no real provider, no socket).
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const panels = vi.hoisted(() => ({
  chat: vi.fn(),
  projects: vi.fn(),
  agents: vi.fn(),
  agentTeams: vi.fn(),
  team: vi.fn(),
  gitStatus: vi.fn(),
  gitCommit: vi.fn(),
  gitDraft: vi.fn(),
  gitDiff: vi.fn(),
  worktrees: vi.fn(),
  processes: vi.fn(),
  stopServerProcess: vi.fn(),
  closeTerminal: vi.fn(),
  closeSession: vi.fn(),
  files: vi.fn(),
  readFile: vi.fn(),
  setTeam: vi.fn(),
  refusalOf: (e: unknown) => (e as { says?: string }).says
}))
const updateProject = vi.hoisted(() => vi.fn())
const routines = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() }))
vi.mock("../../../engine", () => ({ engine: { panels, routines, projects: { update: updateProject }, changes: () => () => {} } }))

import type { ReactNode } from "react"
import { MemoryRouter } from "react-router"
import { ChatProcesses, MemberPicker, Panels, PinnedTabs } from "./index"
import { ChatProvider, type ChatCtxValue } from "../chat-context"
import { fakeEditorLayout } from "./code-editor-test"
import { DiffView } from "./diff-view"
import { GitTab } from "./git"
import type { GitState } from "./types"
import { checkOfCron, cronOfCheck } from "./rules"
import { resetMemory, setSideTabs, toggleSidePin, updateMemory } from "./memory"
import { StepsTab } from "./steps"
import { clearResourceCache } from "../../../state/resource"

afterEach(cleanup)
beforeEach(() => {
  clearResourceCache()
  localStorage.clear()
  resetMemory()
  for (const fn of Object.values(routines)) fn.mockReset().mockResolvedValue([])
  for (const fn of Object.values(panels)) {
    if (typeof fn === "function" && "mockReset" in fn) (fn as ReturnType<typeof vi.fn>).mockReset()
  }
})

// What Steps and Results read of the chat.
const said = { works: [], agents: [], chat: { messages: [] }, actions: {} } as unknown as ChatCtxValue
const inChat = ({ children }: { children: ReactNode }) => <ChatProvider value={said}>{children}</ChatProvider>
const git = (over: Partial<GitState> = {}): GitState => ({ repo: true, branch: "feat/x", base: "main", upstream: null, ahead: 0, behind: 0, files: [{ path: "a.ts", status: "modified" }], remote: true, gh: true, pr: null, commits: [], conflicts: [], ...over })
const row = (over = {}) => ({ id: "c1", projectId: "p1", agentIds: [], worktree: null, visibility: "private", people: [], ...over }) as never

test("a dirty repository puts the primary button on Commit, and a commit sends its message", async () => {
  panels.gitCommit.mockResolvedValue({ sha: "abc" })
  const changed = vi.fn()
  render(<GitTab chatId="c1" state={git()} failed={false} chat={row()} onChanged={changed} newBranch={null} onNewBranch={() => {}} />)
  const commit = screen.getByRole("button", { name: "Commit 1 file" })
  expect(commit.getAttribute("data-variant")).toBe("primary") // the first step not done holds the primary button
  expect((commit as HTMLButtonElement).disabled).toBe(true) // an empty message waits
  fireEvent.change(screen.getByLabelText("Commit message"), { target: { value: "fix a" } })
  await waitFor(() => expect((screen.getByRole("button", { name: "Commit 1 file" }) as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(screen.getByRole("button", { name: "Commit 1 file" }))
  await waitFor(() => expect(panels.gitCommit).toHaveBeenCalledWith("c1", "fix a"))
  await screen.findByText("Committed.")
  expect(changed).toHaveBeenCalled()
})

test("git's own words show when it refuses", async () => {
  panels.gitCommit.mockRejectedValue({ says: "nothing staged" })
  render(<GitTab chatId="c1" state={git()} failed={false} chat={row()} onChanged={() => {}} newBranch={null} onNewBranch={() => {}} />)
  fireEvent.change(screen.getByLabelText("Commit message"), { target: { value: "x" } })
  fireEvent.click(await screen.findByRole("button", { name: "Commit 1 file" }))
  expect((await screen.findByRole("alert")).textContent).toBe("nothing staged")
})

test("a folder that is not a repository says so", () => {
  render(<GitTab chatId="c1" state={git({ repo: false })} failed={false} chat={row()} onChanged={() => {}} newBranch={null} onNewBranch={() => {}} />)
  expect(screen.getByText(/isn't a git repository/)).toBeTruthy()
})

test("a clean branch with commits to push has Push as its first step", () => {
  render(<GitTab chatId="c1" state={git({ files: [], ahead: 2 })} failed={false} chat={row()} onChanged={() => {}} newBranch={null} onNewBranch={() => {}} />)
  expect(screen.getByRole("button", { name: "Push 2 commits" }).getAttribute("data-variant")).toBe("primary")
})

test("dragging over a diff's line numbers picks them and the comment goes to the message box", async () => {
  fakeEditorLayout()
  const add = vi.fn()
  render(<DiffView path="x.rs" patch={"@@ -3,3 +3,3 @@\n keep\n-old\n+new\n keep2\n"} onAddToChat={add} />)
  const number = (n: number, kind: string) =>
    waitFor(() => {
      const el = document.querySelector("diffs-container")?.shadowRoot?.querySelector(`[data-column-number="${n}"][data-line-type*="${kind}"]`)
      if (!el) throw new Error(`no line ${n}`)
      return el
    }, { timeout: 8000 })
  const at = { bubbles: true, composed: true, button: 0, pointerId: 1, pointerType: "mouse" }
  fireEvent(await number(3, "context"), new PointerEvent("pointerdown", at))
  document.elementFromPoint = () => null
  const end = await number(4, "addition")
  ;(document.querySelector("diffs-container")!.shadowRoot as unknown as { elementFromPoint: unknown }).elementFromPoint = () => end
  fireEvent(end, new PointerEvent("pointermove", at))
  fireEvent(end, new PointerEvent("pointerup", at))
  fireEvent.change(await screen.findByLabelText("Comment on these lines"), { target: { value: "why" } })
  fireEvent.click(screen.getByRole("button", { name: "Add to chat" }))
  expect(add).toHaveBeenCalledWith("Review comment on `x.rs` lines 3–4 (new): why")
})

test("a panel opened again has the tabs it was left with", async () => {
  panels.chat.mockResolvedValue(row())
  panels.projects.mockResolvedValue([{ id: "p1", path: null, name: "P" }])
  for (const list of [panels.agents, panels.agentTeams]) list.mockResolvedValue([])
  panels.team.mockResolvedValue(undefined)
  const show = () => render(<Panels chatId="c9" turns={[]} onAddToChat={() => {}} onClose={() => {}} request={null} />, { wrapper: inChat })
  const first = render(<Panels chatId="c9" turns={[]} onAddToChat={() => {}} onClose={() => {}} request={{ seq: 1, kind: "tab", tab: "git" }} />, { wrapper: inChat })
  expect((await screen.findByRole("tab", { name: /Pull request/ })).getAttribute("aria-selected")).toBe("true")
  first.unmount()
  show()
  expect(screen.getByRole("tab", { name: /Pull request/ }).getAttribute("aria-selected")).toBe("true")
})

const use = { cpu: 1, memory: 2e6 }
test("a chat lists its own processes with a Stop, and shows nothing when none run", async () => {
  panels.processes.mockResolvedValue({
    servers: [{ pid: 40, command: "vite", ports: [5173], chatIds: ["c1"], projectId: null, folder: "/p", nested: false, ...use }],
    terminals: [],
    sessions: [],
    connections: [],
    usage: { ...use, cores: 8, totalMemory: 1, parts: [] }
  })
  panels.stopServerProcess.mockResolvedValue(undefined)
  const { container } = render(<ChatProcesses chatId="c1" agentOf={() => ({ name: "Ana", color: null, position: 0 })} onSeeAll={() => {}} />)
  fireEvent.click(await screen.findByRole("button", { name: /1 process running/ }))
  expect(await screen.findByText("vite · :5173")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Stop: vite · :5173" }))
  await waitFor(() => expect(panels.stopServerProcess).toHaveBeenCalledWith(40))
  cleanup()
  panels.processes.mockResolvedValue({ servers: [], terminals: [], sessions: [], connections: [], usage: { ...use, cores: 8, totalMemory: 1, parts: [] } })
  panels.processes.mockClear()
  const empty = render(<ChatProcesses chatId="c1" agentOf={() => ({ name: "Ana", color: null, position: 0 })} onSeeAll={() => {}} />)
  await waitFor(() => expect(panels.processes).toHaveBeenCalled())
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(empty.container.textContent).toBe("")
  void container
})

test("the panel opens on the steps, with the words the chat has: without a folder, steps, results and the browser", async () => {
  panels.chat.mockResolvedValue(row({ projectId: null }))
  panels.projects.mockResolvedValue([])
  panels.agents.mockResolvedValue([])
  panels.agentTeams.mockResolvedValue([])
  panels.team.mockResolvedValue(undefined)
  panels.gitStatus.mockRejectedValue(new Error("no folder"))
  render(<Panels chatId="c1" turns={[]} onAddToChat={() => {}} onClose={() => {}} />, { wrapper: inChat })
  expect((await screen.findByRole("tab", { name: "Steps" })).getAttribute("aria-selected")).toBe("true")
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Steps", "Artifacts", "Browser"])
})

test("a git folder with a team server offers every tab, and Members opens", async () => {
  panels.chat.mockResolvedValue(row({ visibility: "shared", people: [{ personId: "u1", role: "owner" }] }))
  panels.projects.mockResolvedValue([{ id: "p1", path: "/p", name: "P" }])
  panels.agents.mockResolvedValue([])
  panels.agentTeams.mockResolvedValue([])
  panels.team.mockResolvedValue({ me: { id: "u1", role: "owner" }, members: [{ userId: "u1", name: "Ana Souza" }, { userId: "u2", name: "Rui" }] })
  panels.gitStatus.mockResolvedValue(git())
  panels.worktrees.mockResolvedValue([])
  render(<Panels chatId="c1" turns={[]} onAddToChat={() => {}} onClose={() => {}} request={{ seq: 1, kind: "tab", tab: "members" }} />, { wrapper: inChat })
  fireEvent.click(await screen.findByRole("button", { name: "Add a person" }))
  expect(screen.getByText("Rui")).toBeTruthy() // a candidate to add
  expect((await screen.findByRole("tab", { name: "Members" })).getAttribute("aria-selected")).toBe("true")
})

test("git is asked once the folder is known, and Diff shows what isn't committed", async () => {
  fakeEditorLayout()
  panels.files.mockResolvedValue([])
  panels.chat.mockResolvedValue(row())
  panels.projects.mockResolvedValue([{ id: "p1", path: "/late", name: "P" }]) // the folder comes after the panel is on screen
  panels.agents.mockResolvedValue([])
  panels.agentTeams.mockResolvedValue([])
  panels.team.mockResolvedValue(undefined)
  let answer = (_: GitState) => {}
  panels.gitStatus.mockReturnValue(new Promise<GitState>((done) => (answer = done)))
  panels.worktrees.mockResolvedValue([])
  panels.gitDiff.mockResolvedValue([{ path: "a.ts", status: "modified", added: 1, removed: 1, patch: "@@ -1 +1 @@\n-old line\n+new line\n" }])
  render(<Panels chatId="c1" turns={[]} onAddToChat={() => {}} onClose={() => {}} />, { wrapper: inChat })
  await waitFor(() => expect(panels.gitStatus).toHaveBeenCalled())
  expect(screen.queryByRole("tab", { name: "Browser" })).toBeNull() // the words come together, not one by one
  answer(git())
  const changes = await screen.findByRole("tab", { name: "Changes" })
  fireEvent.click(screen.getByRole("button", { name: "More actions" }))
  expect(await screen.findByRole("menuitem", { name: "Pull request" })).toBeTruthy()
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" })
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull())
  fireEvent.click(changes)
  expect(await screen.findByText("Not committed yet", {}, { timeout: 8000 })).toBeTruthy()
  await waitFor(() => expect(document.querySelector("diffs-container")?.shadowRoot?.textContent).toContain("new line"), { timeout: 8000 })
})

test("inviting an agent from a project's chat says it joins the project, and brings it into both", async () => {
  updateProject.mockResolvedValue({})
  panels.setTeam.mockResolvedValue({})
  const agent = (id: string, name: string) => ({ id, name, title: "", model: "x/y", builtin: null, archivedAt: null })
  const ctx = { chat: row({ agentIds: ["teo"] }), project: { id: "p1", name: "Apotek", agentIds: ["teo"] }, agents: [agent("teo", "Teo"), agent("bia", "Bia")], teams: [], projects: [], folder: null, people: [], me: undefined, team: false } as never
  render(<MemoryRouter><MemberPicker chatId="c1" ctx={ctx} onSession={() => {}} /></MemoryRouter>)
  fireEvent.click(screen.getByRole("button", { name: /Teo/ }))
  fireEvent.click(await screen.findByText("Invite agent"))
  fireEvent.click(await screen.findByRole("checkbox", { name: /Bia/ }))
  expect(screen.getByText("This also adds to the project Apotek: Bia.")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Invite" }))
  await waitFor(() => expect(panels.setTeam).toHaveBeenCalledWith("c1", ["teo", "bia"], {}))
  expect(updateProject).toHaveBeenCalledWith("p1", { agentIds: ["teo", "bia"] })
})

test("the lead's check is a routine of this chat: off until an hour is chosen, and it follows the lead", async () => {
  panels.setTeam.mockResolvedValue({})
  const agent = (id: string, name: string) => ({ id, name, title: "", model: "x/y", builtin: null, archivedAt: null })
  const ctx = { chat: row({ projectId: null, agentIds: ["teo", "bia"] }), project: undefined, agents: [agent("teo", "Teo"), agent("bia", "Bia")], teams: [], projects: [], folder: null, people: [], me: undefined, team: false } as never
  const open = () => fireEvent.click(screen.getByRole("button", { name: /Teo/ }))
  const { unmount } = render(<MemoryRouter><MemberPicker chatId="c1" ctx={ctx} onSession={() => {}} /></MemoryRouter>)
  open()
  fireEvent.click(await screen.findByRole("menuitem", { name: /Lead's check.*Off/ }))
  fireEvent.click(await screen.findByRole("button", { name: /When/ }))
  fireEvent.click(await screen.findByRole("option", { name: "Weekdays" }))
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await waitFor(() => expect(routines.create).toHaveBeenCalledWith(expect.objectContaining({ agentId: "teo", cron: "0 9 * * 1-5", runIn: "chat", runChatId: "c1" })))
  unmount()
  clearResourceCache()
  routines.list.mockResolvedValue([{ id: "r1", enabled: true, ...routines.create.mock.calls[0]![0] }])
  render(<MemoryRouter><MemberPicker chatId="c1" ctx={ctx} onSession={() => {}} /></MemoryRouter>)
  open()
  expect(await screen.findByText("Weekdays, 09:00")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Make lead" }))
  await waitFor(() => expect(routines.remove).toHaveBeenCalledWith("r1"))
  expect(routines.create).toHaveBeenLastCalledWith(expect.objectContaining({ agentId: "bia", cron: "0 9 * * 1-5" }))
})

test("the check's hours survive the trip to a cron and back; another pattern is left alone", () => {
  for (const at of [{ days: "daily", time: "07:30" }, { days: "weekdays", time: "18:05" }, { days: "hourly", time: "09:00" }] as const) expect(checkOfCron(cronOfCheck(at))).toEqual(at)
  expect(checkOfCron("*/5 * * * *")).toBeUndefined()
})

test("a pinned tab shows in the title bar where the chat has it; pressing it opens the panel, and closes it when it shows", async () => {
  panels.chat.mockResolvedValue(row())
  panels.projects.mockResolvedValue([{ id: "p1", path: "/x" }])
  panels.agents.mockResolvedValue([])
  panels.agentTeams.mockResolvedValue([])
  panels.team.mockResolvedValue(null)
  panels.gitStatus.mockResolvedValue(git({ repo: false }))
  updateMemory((w) => toggleSidePin(toggleSidePin(w, "files"), "git")) // this chat's folder isn't a git repository
  const onOpenTab = vi.fn()
  const onClose = vi.fn()
  const bar = (panelOpen: boolean) => <PinnedTabs chatId="c1" edited={false} panelOpen={panelOpen} onOpenTab={onOpenTab} onShowShell={() => {}} onClose={onClose} />
  const { rerender } = render(bar(false))
  fireEvent.click(await screen.findByRole("button", { name: "Files" }))
  expect(onOpenTab).toHaveBeenCalledWith("files")
  expect(screen.getAllByRole("button")).toHaveLength(1)
  updateMemory((w) => setSideTabs(w, "c1", { open: ["files"], current: "files" }))
  rerender(bar(true))
  fireEvent.click(screen.getByRole("button", { name: "Files", pressed: true }))
  expect(onClose).toHaveBeenCalledOnce()
  expect(onOpenTab).toHaveBeenCalledOnce()
})

test("Steps draws a request's parts as a timeline, a line opens its part, and the file changes are a result", () => {
  const openPart = vi.fn()
  const part = (id: string, title: string, state: string) => ({ task: { id, title, createdAt: Date.now() - 60_000, closedAt: null }, state, agentIds: ["bia"], subs: [] })
  const value = { ...said, works: [{ id: "w", title: "Ship it", ready: 1, total: 2, ended: false, startedAt: Date.now() - 60_000, parts: [part("a", "Prices", "ready"), part("b", "Publish", "failed")] }], actions: { openPart } } as unknown as ChatCtxValue
  const onShowChanges = vi.fn()
  const turns = [{ turnId: "t", agentId: null, agentName: "Bia", at: 1, revertedAt: null, changes: [{ path: "a.ts", status: "modified" as const, added: 3, removed: 1 }] }]
  render(<ChatProvider value={value}><StepsTab turns={turns} onShowChanges={onShowChanges} /></ChatProvider>)
  expect(screen.getByText(/1 of 2 steps ready/)).toBeTruthy()
  expect(screen.getByText("Failed")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: /Publish/ }))
  expect(openPart).toHaveBeenCalledWith("b")
  fireEvent.click(screen.getByRole("button", { name: /File changes.*1 file/ }))
  expect(onShowChanges).toHaveBeenCalled()
})
