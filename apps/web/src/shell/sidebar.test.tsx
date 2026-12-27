import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { MemoryRouter, useLocation } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({
  changes: () => () => {},
  workspaces: { renameChat: vi.fn(), removeChat: vi.fn(), removeProject: vi.fn(), reorderChats: vi.fn(), reorderProjects: vi.fn(), createChannel: vi.fn(), createProject: vi.fn(), repositories: vi.fn(async () => ({ git: "ready", repositories: [] })), folders: vi.fn(), paused: vi.fn(), setPaused: vi.fn() },
  usage: { accounts: vi.fn(), readLimits: vi.fn() }
}))
vi.mock("../engine", () => ({ engine }))

import { resetPrefs, updatePrefs } from "./prefs"
import { Sidebar } from "./sidebar"
import { ShortcutsProvider } from "./shortcuts"
import { agent, chat, project, Shell, status } from "./test-support"
import type { ShellData } from "./store"

setLocale("en")
afterEach(() => {
  cleanup()
  localStorage.clear()
  resetPrefs()
})
beforeEach(() => {
  for (const fn of Object.values(engine.workspaces)) fn.mockReset().mockResolvedValue(undefined)
  engine.workspaces.paused.mockResolvedValue(false)
  engine.usage.accounts.mockReset().mockResolvedValue([])
})

const Where = () => <output data-testid="where">{useLocation().pathname + useLocation().search}</output>
const data = (over: Partial<ShellData> = {}): Partial<ShellData> => ({
  agents: [agent("a1", "Ana")],
  projects: [project("p1", "Atlas")],
  chats: [chat("old", "Old plan", { createdAt: 1 }), chat("new", "New idea", { createdAt: 9 }), chat("asks", "Needs me", { createdAt: 2 }), chat("inp", "In project", { projectId: "p1" })],
  statuses: new Map([["asks", status("asks", "waiting", { agentId: "a1" })]]),
  ...over
})
const onFold = vi.fn()
const show = (d: Partial<ShellData> = data(), folded = false, at = "/") =>
  render(
    <ShortcutsProvider defaultOptions={{ platform: "mac" }}>
      <Shell data={d} at={at}>
        <Sidebar folded={folded} pause={{ paused: false, toggle: () => {} }} onPalette={() => {}} onFold={onFold} />
        <Where />
      </Shell>
    </ShortcutsProvider>
  )

test("the places open their screens, and Notifications is the bell in the foot", () => {
  show(data({ pending: 3 }))
  const nav = screen.getByRole("tree", { name: "Navigation" })
  expect(within(nav).getAllByRole("treeitem").map((i) => i.textContent)).toEqual(["Home", "Tasks", "Agenda", "Agents", "Routines", "Memory", "Artifacts"])
  fireEvent.click(screen.getByRole("button", { name: "Notifications, 3" }))
  expect(screen.getByTestId("where").textContent).toBe("/inbox")
})

test("the open place is marked, and Tab stops once on the places", () => {
  show(data(), false, "/tasks")
  const nav = screen.getByRole("tree", { name: "Navigation" })
  expect(within(nav).getByRole("treeitem", { name: "Tasks" }).getAttribute("aria-current")).toBe("page")
  expect(within(nav).getAllByRole("treeitem").filter((i) => i.tabIndex === 0)).toHaveLength(1)
})

test("channels list whose turn it is first, with what it says and where it opens", () => {
  show()
  const lists = screen.getByRole("tree", { name: "Projects and chats" })
  const titles = within(lists).getAllByRole("treeitem").map((i) => i.querySelector("[data-part=title]")?.textContent)
  expect(titles).toEqual(["Projects", "Atlas", "Channels", "Needs me", "New idea", "Old plan"])
  expect(within(lists).getByText("Ana waits for your OK")).toBeTruthy()
  fireEvent.click(within(lists).getByRole("treeitem", { name: /New idea/ }))
  expect(screen.getByTestId("where").textContent).toBe("/chat/new")
})

test("a project opens to its chats; the empty states say so", () => {
  show()
  fireEvent.click(screen.getByRole("treeitem", { name: /Atlas/ }))
  expect(screen.getByRole("treeitem", { name: /In project/ })).toBeTruthy()
  cleanup()
  show(data({ chats: [], projects: [] }))
  expect(screen.getByText("No projects")).toBeTruthy()
  expect(screen.getByText("No channels yet")).toBeTruthy()
})

test("the project of the open chat folds too, and stands for the chat while folded", () => {
  const one = [chat("inp", "In project", { projectId: "p1" }), chat("two", "Second", { projectId: "p1" })]
  show(data({ chats: one }), false, "/chat/inp")
  const row = () => screen.getByRole("treeitem", { name: /Atlas/ })
  expect(screen.getByText("In project")).toBeTruthy()
  expect(row().dataset.active).toBeUndefined()
  fireEvent.click(row())
  expect(screen.queryByText("In project")).toBeNull()
  expect(row().getAttribute("aria-expanded")).toBe("false")
  expect(row().dataset.active).toBe("true")
  fireEvent.click(row())
  expect(screen.getByText("In project")).toBeTruthy()
})

test("five chats per group until Show more, and the open chat always shows", () => {
  const many = Array.from({ length: 8 }, (_, i) => chat(`c${i}`, `Chat ${i}`, { createdAt: 100 - i }))
  show(data({ chats: many }), false, "/chat/c7")
  const lists = screen.getByRole("tree", { name: "Projects and chats" })
  expect(within(lists).getByText("Chat 7")).toBeTruthy()
  expect(within(lists).queryByText("Chat 6")).toBeNull()
  fireEvent.click(within(lists).getByRole("treeitem", { name: /Show 2 more/ }))
  expect(within(lists).getByText("Chat 6")).toBeTruthy()
  expect(within(lists).getByRole("treeitem", { name: "Show less" })).toBeTruthy()
})

test("does not offer Show more when the open chat already reveals every chat", () => {
  const six = Array.from({ length: 6 }, (_, i) => chat(`c${i}`, `Chat ${i}`, { createdAt: 100 - i }))
  show(data({ chats: six }), false, "/chat/c5")
  const lists = screen.getByRole("tree", { name: "Projects and chats" })
  expect(within(lists).queryByRole("treeitem", { name: /Show 0 more/ })).toBeNull()
})

test("it says there is nothing only when the lists really came empty", () => {
  const none = { chats: [], projects: [], statuses: new Map() }
  const empty = () => [screen.queryByText("No projects"), screen.queryByText("No channels yet")].filter(Boolean).length
  show(data({ ...none, loaded: false }))
  expect(empty()).toBe(0)
  expect(screen.queryByRole("alert")).toBeNull()
  cleanup()
  const reload = vi.fn()
  show(data({ ...none, loaded: false, failed: "503 Service Unavailable", reload }))
  expect(empty()).toBe(0)
  fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Try again" }))
  expect(reload).toHaveBeenCalledOnce()
  cleanup()
  show(data(none))
  expect(empty()).toBe(2)
})

test("a closed section stays closed, and says how many chats wait for you", () => {
  updatePrefs(() => ({ collapsedSections: ["chats"] }))
  show()
  expect(screen.queryByText("Old plan")).toBeNull()
  expect(screen.getByText("1 chat waits for you")).toBeTruthy()
})

test("folded, it is a rail: each place is named by its icon", () => {
  show(data({ pending: 2 }), true)
  expect(screen.queryByRole("tree", { name: "Projects and chats" })).toBeNull()
  expect(screen.getByRole("treeitem", { name: "Tasks" })).toBeTruthy()
  expect(screen.getByRole("treeitem", { name: "Search or go to…" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Open the sidebar (⌘.)" }))
  expect(onFold).toHaveBeenCalledOnce()
})

test("Rename trims the name and sends it", async () => {
  show()
  fireEvent.click(screen.getByRole("button", { name: "More actions for Old plan" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Rename" }))
  const field = await screen.findByLabelText("Rename")
  fireEvent.change(field, { target: { value: "  Better plan  " } })
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await waitFor(() => expect(engine.workspaces.renameChat).toHaveBeenCalledWith("old", "Better plan"))
})

test("Delete asks first; deleting the open chat goes home", async () => {
  show(data(), false, "/chat/old")
  fireEvent.click(screen.getByRole("button", { name: "More actions for Old plan" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }))
  expect(await screen.findByText("Delete this chat?")).toBeTruthy()
  expect(engine.workspaces.removeChat).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Delete" }))
  await waitFor(() => expect(engine.workspaces.removeChat).toHaveBeenCalledWith("old"))
  expect(screen.getByTestId("where").textContent).toBe("/")
})

// jsdom has no layout, so this pins the class: faded out, the age or count is painted over the dots and took their clicks.
test("a row's age and count never take the pointer from its actions", () => {
  show(data({ chats: [chat("old", "Old plan", { lastAt: Date.now() - 7_200_000 })] }))
  for (const name of ["More actions for Old plan", "More actions for Atlas"]) {
    const rest = screen.getByRole("button", { name }).parentElement!.previousElementSibling!
    expect(rest.textContent).not.toBe("")
    expect(rest.classList.contains("pointer-events-none")).toBe(true)
  }
})

test("a project menu: overview, new chat in it, delete after asking", async () => {
  show()
  fireEvent.click(screen.getByRole("button", { name: "New chat in Atlas" }))
  expect(screen.getByTestId("where").textContent).toBe("/?project=p1")
  fireEvent.click(screen.getByRole("button", { name: "More actions for Atlas" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Delete project" }))
  fireEvent.click(await screen.findByRole("button", { name: "Delete project" }))
  await waitFor(() => expect(engine.workspaces.removeProject).toHaveBeenCalledWith("p1"))
})

test("dropping a chat on another saves the group's new order", async () => {
  show()
  const lists = screen.getByRole("tree", { name: "Projects and chats" })
  const row = (name: RegExp) => within(lists).getByRole("treeitem", { name })
  const store: Record<string, string> = {}
  const transfer = { effectAllowed: "", setData: (k: string, v: string) => (store[k] = v) }
  fireEvent.dragStart(row(/Old plan/), { dataTransfer: transfer })
  fireEvent.dragOver(row(/Needs me/), { dataTransfer: transfer, clientY: -10 })
  fireEvent.drop(row(/Needs me/), { dataTransfer: transfer })
  await waitFor(() => expect(engine.workspaces.reorderChats).toHaveBeenCalledWith(null, ["old", "asks", "new"]))
})

test("a place dragged to a new spot is remembered on this computer", () => {
  show()
  const nav = screen.getByRole("tree", { name: "Navigation" })
  const transfer = { effectAllowed: "", setData: () => {} }
  const item = (name: string) => within(nav).getByRole("treeitem", { name })
  fireEvent.dragStart(item("Memory"), { dataTransfer: transfer })
  fireEvent.dragOver(item("Home"), { dataTransfer: transfer, clientY: -10 })
  fireEvent.drop(item("Home"), { dataTransfer: transfer })
  expect(JSON.parse(localStorage.getItem("zorel.prefs")!).places[0]).toBe("nav-memory")
})

test("New channel and New project open their dialogs", async () => {
  show()
  fireEvent.click(screen.getByRole("button", { name: "New channel" }))
  expect(await screen.findByRole("dialog", { name: "New channel" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  fireEvent.click(screen.getByRole("button", { name: "New project" }))
  expect(await screen.findByRole("dialog", { name: "New project" })).toBeTruthy()
})
