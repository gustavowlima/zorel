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
  worktrees: vi.fn(),
  processes: vi.fn(),
  stopServerProcess: vi.fn(),
  closeTerminal: vi.fn(),
  closeSession: vi.fn(),
  files: vi.fn(),
  readFile: vi.fn(),
  refusalOf: (e: unknown) => (e as { says?: string }).says
}))
vi.mock("../../../engine", () => ({ engine: { panels, changes: () => () => {} } }))

import { ChatProcesses, Panels } from "./index"
import { DiffView } from "./changes"
import { GitTab } from "./git"
import type { GitState } from "./types"

afterEach(cleanup)
beforeEach(() => {
  for (const fn of Object.values(panels)) {
    if (typeof fn === "function" && "mockReset" in fn) (fn as ReturnType<typeof vi.fn>).mockReset()
  }
})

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

test("dragging over diff lines picks them and the comment goes to the message box", () => {
  const add = vi.fn()
  render(<DiffView path="x.rs" patch={"--- a/x\n+++ b/x\n@@ -3,3 +3,3 @@\n keep\n-old\n+new\n keep2\n"} onAddToChat={add} />)
  const rows = screen.getAllByRole("row")
  fireEvent.pointerDown(rows[1]!)
  fireEvent.pointerEnter(rows[3]!)
  fireEvent.pointerUp(window)
  fireEvent.change(screen.getByLabelText("Comment on these lines"), { target: { value: "why" } })
  fireEvent.click(screen.getByRole("button", { name: "Add to chat" }))
  expect(add).toHaveBeenCalledWith("Review comment on `x.rs` lines 3–4 (new): why")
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
  const { container } = render(<ChatProcesses chatId="c1" agentName={() => "Ana"} onSeeAll={() => {}} />)
  fireEvent.click(await screen.findByRole("button", { name: /1 process running/ }))
  expect(await screen.findByText("vite · :5173")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Stop: vite · :5173" }))
  await waitFor(() => expect(panels.stopServerProcess).toHaveBeenCalledWith(40))
  cleanup()
  panels.processes.mockResolvedValue({ servers: [], terminals: [], sessions: [], connections: [], usage: { ...use, cores: 8, totalMemory: 1, parts: [] } })
  panels.processes.mockClear()
  const empty = render(<ChatProcesses chatId="c1" agentName={() => "Ana"} onSeeAll={() => {}} />)
  await waitFor(() => expect(panels.processes).toHaveBeenCalled())
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(empty.container.textContent).toBe("")
  void container
})

test("with no tab open the panel offers what can open: a chat without a folder only the browser", async () => {
  panels.chat.mockResolvedValue(row({ projectId: null }))
  panels.projects.mockResolvedValue([])
  panels.agents.mockResolvedValue([])
  panels.agentTeams.mockResolvedValue([])
  panels.team.mockResolvedValue(undefined)
  panels.gitStatus.mockRejectedValue(new Error("no folder"))
  render(<Panels chatId="c1" turns={[]} onAddToChat={() => {}} onClose={() => {}} />)
  await waitFor(() => expect(screen.getAllByRole("button", { name: /Agents' browser/ }).length).toBe(1))
  expect(screen.queryByRole("button", { name: "Files" })).toBeNull()
  expect(screen.queryByRole("button", { name: "Pull request" })).toBeNull()
})

test("a git folder with a team server offers every tab, and Members opens", async () => {
  panels.chat.mockResolvedValue(row({ visibility: "shared", people: [{ personId: "u1", role: "owner" }] }))
  panels.projects.mockResolvedValue([{ id: "p1", path: "/p", name: "P" }])
  panels.agents.mockResolvedValue([])
  panels.agentTeams.mockResolvedValue([])
  panels.team.mockResolvedValue({ me: { id: "u1", role: "owner" }, members: [{ userId: "u1", name: "Ana Souza" }, { userId: "u2", name: "Rui" }] })
  panels.gitStatus.mockResolvedValue(git())
  panels.worktrees.mockResolvedValue([])
  render(<Panels chatId="c1" turns={[]} onAddToChat={() => {}} onClose={() => {}} request={{ seq: 1, kind: "tab", tab: "members" }} />)
  await screen.findByText("Add a person")
  expect(screen.getByText("Rui")).toBeTruthy() // a candidate to add
  expect(screen.getByRole("button", { name: "Open in the panel" })).toBeTruthy()
})
