import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { useLocation } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({
  changes: () => () => {},
  workspaces: { renameChat: vi.fn(), removeChat: vi.fn(), removeProject: vi.fn(), reorderChats: vi.fn(), reorderProjects: vi.fn(), createChannel: vi.fn(), createProject: vi.fn(), repositories: vi.fn(async () => ({ git: "ready", repositories: [] })), folders: vi.fn(), paused: vi.fn(), setPaused: vi.fn() },
  projects: { update: vi.fn() },
  usage: { accounts: vi.fn(), readLimits: vi.fn() },
  settings: { serverVersion: vi.fn(async () => ({ current: null, latest: null, behind: false })) }
}))
vi.mock("../engine", () => ({ engine }))

import { type Platform, setPlatform } from "../platform"
import { resetPrefs, updatePrefs } from "./prefs"
import { AppHeader } from "./app-header"
import { Rail } from "./rail"
import { Sidebar } from "./sidebar"
import { ShortcutsProvider } from "./shortcuts"
import { agent, chat, project, Shell, status } from "./test-support"
import type { ShellData } from "./store"

setLocale("en")
setPlatform({ kind: "web", call: vi.fn(), openChannel: vi.fn(), supports: () => false } as unknown as Platform)
afterEach(async () => {
  cleanup()
  await new Promise((done) => setTimeout(done)) // a drag swallows the click that ends it, for a moment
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
const onPalette = vi.fn()
const onPause = vi.fn()
const show = (d: Partial<ShellData> = data(), at = "/chat/none") =>
  render(
    <ShortcutsProvider defaultOptions={{ platform: "mac" }}>
      <Shell data={d} at={at}>
        <AppHeader onPalette={onPalette} column={{ open: true, toggle: onFold }} />
        <Rail pause={{ paused: false, toggle: onPause }} lists={{ open: true, toggle: onFold }} />
        <Sidebar />
        <Where />
      </Shell>
    </ShortcutsProvider>
  )

test("the places open their screens by icon, and the header has the search, the column and the bell", async () => {
  show(data({ pending: 3 }))
  const nav = screen.getByRole("tree", { name: "Navigation" })
  expect(within(nav).getAllByRole("treeitem").map((i) => i.getAttribute("aria-label"))).toEqual(["Home", "Chats", "Tasks", "Agenda", "Agents", "Artifacts", "Usage", "More"])
  fireEvent.click(within(nav).getByRole("treeitem", { name: "Agenda" }))
  expect(screen.getByTestId("where").textContent).toBe("/agenda")
  fireEvent.click(screen.getByRole("button", { name: "Notifications, 3" }))
  expect(screen.getByRole("dialog", { name: "Notifications" })).toBeTruthy() // over the screen one is on
  expect(screen.getByTestId("where").textContent).toBe("/agenda")
  fireEvent.keyDown(screen.getByRole("dialog", { name: "Notifications" }), { key: "Escape" })
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  fireEvent.click(screen.getByRole("button", { name: "Notifications, 3" }))
  fireEvent.click(await screen.findByRole("button", { name: "Open the page" }))
  expect(screen.getByTestId("where").textContent).toBe("/inbox")
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  fireEvent.click(screen.getByRole("button", { name: "Search or go to…" }))
  expect(onPalette).toHaveBeenCalledOnce()
  onFold.mockClear()
  fireEvent.click(screen.getByRole("button", { name: /Show or hide the chats sidebar/ }))
  expect(onFold).toHaveBeenCalledOnce()
  onFold.mockClear()
})

test("Chats goes back to the chat last open, else to the one whose turn it is; pressed again, it folds the lists", () => {
  show(data(), "/tasks")
  const nav = screen.getByRole("tree", { name: "Navigation" })
  const go = (name: string) => fireEvent.click(within(nav).getByRole("treeitem", { name }))
  go("Chats")
  expect(screen.getByTestId("where").textContent).toBe("/chat/asks")
  fireEvent.click(screen.getByRole("treeitem", { name: /Old plan/ }))
  go("Tasks")
  go("Chats")
  expect(screen.getByTestId("where").textContent).toBe("/chat/old")
  expect(onFold).not.toHaveBeenCalled()
  go("Chats")
  expect(onFold).toHaveBeenCalledOnce()
})

test("the Usage icon shows each account and what is left of its limits under the pointer", async () => {
  engine.usage.readLimits.mockResolvedValue(undefined)
  engine.usage.accounts.mockResolvedValue([{ id: "a", provider: "claude", kind: "subscription", label: "Claude Max", identity: null, loggedIn: true, limitedUntil: null, usage: { readAt: 1, windows: [{ id: "five_hour", usedPercent: 62, resetsAt: null }] } }])
  show()
  const usage = within(screen.getByRole("tree", { name: "Navigation" })).getByRole("treeitem", { name: "Usage" })
  fireEvent.pointerEnter(usage, { pointerType: "mouse" })
  expect(await screen.findByText("Claude Max")).toBeTruthy()
  expect(screen.getByText("38% left")).toBeTruthy()
  fireEvent.pointerLeave(usage)
  expect(screen.queryByText("Claude Max")).toBeNull()
})

test("the open place is marked, and Tab stops once on the places", () => {
  show(data(), "/tasks")
  const nav = screen.getByRole("tree", { name: "Navigation" })
  expect(within(nav).getByRole("treeitem", { name: "Tasks" }).getAttribute("aria-current")).toBe("page")
  expect(within(nav).getAllByRole("treeitem").filter((i) => i.tabIndex === 0)).toHaveLength(1)
})

test("channels list whose turn it is first, with what it says and where it opens", () => {
  show()
  const lists = screen.getByRole("tree", { name: "Projects and chats" })
  const titles = within(lists).getAllByRole("treeitem").map((i) => i.querySelector("[data-part=title]")?.textContent)
  expect(titles).toEqual(["Projects", "Atlas", "Channels", "Needs me", "New idea", "Old plan"])
  expect(within(lists).getByRole("treeitem", { name: /Needs me.*Ana waits for your OK/ })).toBeTruthy()
  fireEvent.click(within(lists).getByRole("treeitem", { name: /New idea/ }))
  expect(screen.getByTestId("where").textContent).toBe("/chat/new")
})

test("a project opens to its channels; an empty one says so", () => {
  show()
  fireEvent.click(screen.getByRole("treeitem", { name: /Atlas/ }))
  expect(screen.getByRole("treeitem", { name: /In project/ })).toBeTruthy()
  cleanup()
  updatePrefs(() => ({ expandedProjects: ["p1"] }))
  show(data({ chats: [] }))
  expect(screen.getAllByText("No channels yet")).toHaveLength(2)
})

test("a folded project says how many of its channels wait for you; open, the channel says it", () => {
  show(data({ statuses: new Map([["inp", status("inp", "waiting", { agentId: "a1" })]]) }))
  const atlas = () => screen.getByRole("treeitem", { name: /Atlas/ })
  expect(within(atlas()).getByLabelText("1 chat waits for you")).toBeTruthy()
  fireEvent.click(atlas())
  expect(within(atlas()).queryByLabelText("1 chat waits for you")).toBeNull()
  expect(screen.getByRole("treeitem", { name: /In project/ }).dataset.emphasis).toBe("true")
})

test("a channel shows who works in it, or waits for you, under its name; a folded project shows the faces", () => {
  const team = [agent("a1", "Ana"), agent("a2", "Rex")]
  const busy = status("new", "running", { agentId: "a1", agentIds: ["a1", "a2"] })
  show(data({ agents: team, statuses: new Map([["new", busy], ["asks", status("asks", "waiting", { agentId: "a2" })], ["inp", status("inp", "running", { agentId: "a2" })]]) }))
  const row = (name: RegExp) => screen.getByRole("treeitem", { name })
  expect(within(row(/New idea/)).getByText("2 working")).toBeTruthy()
  expect(row(/New idea/).title).toContain("Ana and Rex are working")
  expect(row(/New idea/).querySelectorAll(".zr-face-working")).toHaveLength(2)
  expect(row(/Needs me/).querySelectorAll(".zr-face")).toHaveLength(1)
  expect(row(/Needs me/).querySelector(".zr-face-working")).toBeNull()
  expect(row(/Old plan/).querySelector(".zr-face")).toBeNull()
  expect(within(row(/Atlas/)).getByRole("img", { name: "1 chat running" }).querySelectorAll(".zr-face")).toHaveLength(1)
})

// jsdom has no hover, so this pins the classes: a project, Channels and a channel answer the pointer as a place does.
test("every row has the same hover, and the open one its mark", () => {
  show(data(), "/chat/old")
  const row = (name: RegExp) => screen.getByRole("treeitem", { name })
  for (const name of [/Agents/, /Atlas/, /Channels/, /New idea/]) {
    expect(row(name).classList.contains("hover:bg-hover")).toBe(true)
    expect(row(name).classList.contains("hover:bg-transparent")).toBe(false)
  }
  expect(row(/Old plan/).dataset.active).toBe("true")
})

test("a channel has a lock only where others are shared", () => {
  const lock = (name: RegExp) => screen.getByRole("treeitem", { name }).querySelector("[data-icon=lock]") !== null
  show(data({ chats: [chat("a", "Mine", { visibility: "private" })] }))
  expect(lock(/Mine/)).toBe(false)
  cleanup()
  show(data({ chats: [chat("a", "Mine", { visibility: "private" }), chat("b", "Ours", { visibility: "shared" })] }))
  expect([lock(/Mine/), lock(/Ours/)]).toEqual([true, false])
})

test("a press on a project opens its page from any screen, and the open one is marked and unfolded", () => {
  show(data(), "/chat/none")
  fireEvent.click(screen.getByRole("treeitem", { name: /Atlas/ }))
  expect(screen.getByTestId("where").textContent).toBe("/projects/p1")
  expect(screen.getByRole("treeitem", { name: /Atlas/ }).dataset.active).toBe("true")
  expect(screen.getByText("In project")).toBeTruthy()
})

test("the project of the open chat folds too, and stands for the chat while folded", () => {
  const one = [chat("inp", "In project", { projectId: "p1" }), chat("two", "Second", { projectId: "p1" })]
  show(data({ chats: one }), "/chat/inp")
  const row = () => screen.getByRole("treeitem", { name: /Atlas/ })
  expect(screen.getByText("In project")).toBeTruthy()
  expect(row().dataset.active).toBeUndefined()
  fireEvent.click(screen.getByRole("button", { name: "Hide the chats of Atlas" }))
  expect(screen.queryByText("In project")).toBeNull()
  expect(row().getAttribute("aria-expanded")).toBe("false")
  expect(row().dataset.active).toBe("true")
  fireEvent.click(screen.getByRole("button", { name: "Show the chats of Atlas" }))
  expect(screen.getByText("In project")).toBeTruthy()
})

test("five chats per group until Show more, and the open chat always shows", () => {
  const many = Array.from({ length: 8 }, (_, i) => chat(`c${i}`, `Chat ${i}`, { createdAt: 100 - i }))
  show(data({ chats: many }), "/chat/c7")
  const lists = screen.getByRole("tree", { name: "Projects and chats" })
  expect(within(lists).getByText("Chat 7")).toBeTruthy()
  expect(within(lists).queryByText("Chat 6")).toBeNull()
  fireEvent.click(within(lists).getByRole("treeitem", { name: /Show 2 more/ }))
  expect(within(lists).getByText("Chat 6")).toBeTruthy()
  expect(within(lists).getByRole("treeitem", { name: "Show less" })).toBeTruthy()
})

test("does not offer Show more when the open chat already reveals every chat", () => {
  const six = Array.from({ length: 6 }, (_, i) => chat(`c${i}`, `Chat ${i}`, { createdAt: 100 - i }))
  show(data({ chats: six }), "/chat/c5")
  const lists = screen.getByRole("tree", { name: "Projects and chats" })
  expect(within(lists).queryByRole("treeitem", { name: /Show 0 more/ })).toBeNull()
})

test("it says there is nothing only when the lists really came empty", () => {
  const none = { chats: [], projects: [], statuses: new Map() }
  const empty = () => screen.queryAllByText("No channels yet").length
  show(data({ ...none, loaded: false }))
  expect(empty()).toBe(0)
  expect(screen.getByRole("status", { name: "Loading" })).toBeTruthy() // the shape of the lists, not their titles alone
  expect(screen.queryByText("Channels")).toBeNull()
  expect(screen.queryByRole("alert")).toBeNull()
  cleanup()
  const reload = vi.fn()
  show(data({ ...none, loaded: false, failed: "503 Service Unavailable", reload }))
  expect(empty()).toBe(0)
  fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Try again" }))
  expect(reload).toHaveBeenCalledOnce()
  cleanup()
  show(data(none))
  expect(empty()).toBe(1)
})

test("a closed section stays closed, and says how many chats wait for you", () => {
  updatePrefs(() => ({ collapsedSections: ["chats"] }))
  show()
  expect(screen.queryByText("Old plan")).toBeNull()
  expect(screen.getByLabelText("1 chat waits for you")).toBeTruthy()
})

test("the lists fold from their own button", () => {
  onFold.mockClear()
  show()
  fireEvent.click(screen.getByRole("button", { name: /⌘\./  }))
  expect(onFold).toHaveBeenCalledOnce()
})

test("Rename trims the name and sends it", async () => {
  show()
  fireEvent.click(screen.getByRole("button", { name: "More actions for Old plan" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Rename" }))
  const field = await screen.findByLabelText("Name")
  fireEvent.change(field, { target: { value: "  Better plan  " } })
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await waitFor(() => expect(engine.workspaces.renameChat).toHaveBeenCalledWith("old", "Better plan"))
})

test("Delete asks first; deleting the open chat goes home", async () => {
  show(data(), "/chat/old")
  fireEvent.click(screen.getByRole("button", { name: "More actions for Old plan" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }))
  expect(await screen.findByText("Delete this chat?")).toBeTruthy()
  expect(engine.workspaces.removeChat).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Delete" }))
  await waitFor(() => expect(engine.workspaces.removeChat).toHaveBeenCalledWith("old"))
  expect(screen.getByTestId("where").textContent).toBe("/")
})

// jsdom has no layout, so this pins the class: faded out, the count is painted over the dots and took their clicks.
test("what a row says at rest never takes the pointer from its actions", () => {
  show(data({ statuses: new Map([["old", status("old", "waiting")], ["inp", status("inp", "waiting")]]) }))
  for (const name of ["More actions for Old plan", "More actions for Atlas"]) {
    const rest = screen.getByRole("button", { name }).parentElement!.previousElementSibling!
    expect(rest.childElementCount).toBe(1)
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

test("a project's folder takes a colour, and gives it back when it was not saved", async () => {
  show(data({ projects: [{ ...project("p1", "Atlas"), color: "coral" }] }))
  const row = screen.getByRole("treeitem", { name: /Atlas/ })
  expect(row.querySelector("svg")?.style.color).toBe("var(--color-agent-6)")
  engine.projects.update.mockReset().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("down"))
  fireEvent.click(screen.getByRole("button", { name: "More actions for Atlas" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Folder colour" }))
  const dialog = await screen.findByRole("dialog", { name: "Folder colour of Atlas" })
  fireEvent.click(within(dialog).getByRole("radio", { name: "Sky" }))
  expect(engine.projects.update).toHaveBeenCalledWith("p1", { color: "sky" })
  fireEvent.click(within(dialog).getByRole("radio", { name: "No colour" }))
  expect(engine.projects.update).toHaveBeenLastCalledWith("p1", { color: null })
  expect((await within(dialog).findByRole("alert")).textContent).toContain("not saved")
  expect((within(dialog).getByRole("radio", { name: "Coral" }) as HTMLInputElement).checked).toBe(true)
})

// jsdom has no layout: each row of the list gets a place, 20px tall, in the order it is drawn.
const layOut = () => {
  const rows = [...document.querySelectorAll<HTMLElement>("[data-reorder]")]
  for (const [i, row] of rows.entries()) row.getBoundingClientRect = () => ({ top: i * 20, bottom: i * 20 + 20, left: 0, width: 100 }) as DOMRect
  return (row: HTMLElement) => rows.indexOf(row) * 20 + 10
}
const drag = (row: HTMLElement, toY: number, from: number) => {
  fireEvent.pointerDown(row, { button: 0, clientY: from })
  fireEvent.pointerMove(window, { clientY: toY })
}
const slot = () => document.querySelector<HTMLElement>("[data-slot]")

test("a dragged chat follows the pointer, an outline marks where it lands, and letting go saves the order", async () => {
  show()
  const lists = screen.getByRole("tree", { name: "Projects and chats" })
  const row = (name: RegExp) => within(lists).getByRole("treeitem", { name })
  const middle = layOut()
  const old = row(/Old plan/)
  drag(old, middle(row(/Needs me/)) - 5, middle(old))
  expect(old.dataset.lifted).toBe("true")
  expect(old.style.transform).toMatch(/^translateY\(-/)
  expect(slot()!.style.top).toBe(`${middle(row(/Needs me/)) - 10}px`)
  expect(row(/Needs me/).style.transform).toBe("translateY(20px)") // it makes room
  fireEvent.pointerUp(window)
  expect(slot()).toBeNull()
  expect(row(/Needs me/).style.transform).toBe("")
  expect(old.style.transform).toBe("")
  await waitFor(() => expect(engine.workspaces.reorderChats).toHaveBeenCalledWith(null, ["old", "asks", "new"]))
})

test("a press that barely moves is a click; over its own place, or with Escape, nothing changes", () => {
  show()
  const nav = screen.getByRole("tree", { name: "Navigation" })
  const tasks = within(nav).getByRole("treeitem", { name: "Tasks" })
  const middle = layOut()
  drag(tasks, middle(tasks) + 2, middle(tasks))
  expect(tasks.dataset.lifted).toBeUndefined()
  fireEvent.pointerUp(window)
  drag(tasks, middle(tasks) + 8, middle(tasks))
  expect(slot()!.style.top).toBe("40px")
  fireEvent.pointerUp(window)
  drag(tasks, 500, middle(tasks))
  expect(slot()).toBeTruthy()
  fireEvent.keyDown(window, { key: "Escape" })
  expect(slot()).toBeNull()
  fireEvent.pointerUp(window)
  expect(JSON.parse(localStorage.getItem("zorel.prefs") ?? "{}").places ?? []).toEqual([])
})

test("a place dragged to a new spot is remembered on this computer", () => {
  show()
  const nav = screen.getByRole("tree", { name: "Navigation" })
  const agents = within(nav).getByRole("treeitem", { name: "Agents" })
  const middle = layOut()
  drag(agents, -10, middle(agents))
  fireEvent.pointerUp(window)
  expect(JSON.parse(localStorage.getItem("zorel.prefs")!).places[0]).toBe("nav-agents")
})

test("the last places wait in More, with settings and the pause; it is marked while one of them is open", async () => {
  show()
  const nav = screen.getByRole("tree", { name: "Navigation" })
  const more = () => within(nav).getByRole("treeitem", { name: "More", hidden: true })
  fireEvent.click(more())
  const panel = await screen.findByRole("dialog", { name: "More" })
  expect(within(panel).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Routines", "Memory", "Settings", "Pause all agents", "Customize sidebar"])
  expect(document.activeElement?.textContent).toBe("Routines")
  fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" })
  fireEvent.click(within(panel).getByRole("menuitem", { name: "Memory" }))
  expect(screen.getByTestId("where").textContent).toBe("/memory")
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  expect(more().dataset.active).toBe("true")
  fireEvent.click(more())
  fireEvent.click(await screen.findByRole("menuitem", { name: "Pause all agents" }))
  expect(onPause).toHaveBeenCalledOnce()
})

test("Customize sidebar chooses the places that stay", async () => {
  onPause.mockClear()
  show()
  const nav = screen.getByRole("tree", { name: "Navigation" })
  const names = () => within(nav).getAllByRole("treeitem", { hidden: true }).map((i) => i.getAttribute("aria-label"))
  fireEvent.click(within(nav).getByRole("treeitem", { name: "More" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Customize sidebar" }))
  fireEvent.click(screen.getByRole("checkbox", { name: "Tasks", checked: true }))
  for (const name of ["Memory", "Pause all agents"]) fireEvent.click(screen.getByRole("checkbox", { name, checked: false }))
  expect(names()).toEqual(["Home", "Chats", "Agenda", "Agents", "Memory", "Artifacts", "Usage", "Pause all agents", "More"])
  fireEvent.click(within(nav).getByRole("treeitem", { name: "Pause all agents", hidden: true }))
  expect(onPause).toHaveBeenCalledOnce()
})

test("whoever never chose their places gets the new ones; a choice stays", () => {
  const shown = (hidden: string[]) => {
    localStorage.setItem("zorel.prefs", JSON.stringify({ hidden }))
    resetPrefs()
    show()
    const names = within(screen.getByRole("tree", { name: "Navigation" })).getAllByRole("treeitem").map((i) => i.getAttribute("aria-label"))
    cleanup()
    return names
  }
  expect(shown(["nav-routines", "nav-memory", "nav-artifacts", "c1"])).toEqual(["Home", "Chats", "Tasks", "Agenda", "Agents", "Artifacts", "Usage", "More"])
  expect(shown(["nav-memory", "nav-artifacts"])).toEqual(["Home", "Chats", "Tasks", "Agenda", "Agents", "Routines", "Usage", "More"])
})

test("a pinned channel comes first; a hidden one waits behind Show more unless it needs you", async () => {
  show()
  const lists = screen.getByRole("tree", { name: "Projects and chats" })
  const titles = () => within(lists).getAllByRole("treeitem").map((i) => i.querySelector("[data-part=title]")?.textContent).slice(3)
  const choose = async (chat: string, action: string) => {
    fireEvent.click(screen.getByRole("button", { name: `More actions for ${chat}` }))
    fireEvent.click(await screen.findByRole("menuitem", { name: action }))
  }
  await choose("Old plan", "Pin")
  expect(titles()).toEqual(["Old plan", "Needs me", "New idea"])
  await choose("New idea", "Hide")
  await choose("Needs me", "Hide") // it waits for an answer: it stays in sight
  expect(titles()).toEqual(["Old plan", "Needs me", "Show 1 more"])
})

test("projects past the fifth wait behind Show more too", () => {
  show(data({ projects: Array.from({ length: 7 }, (_, i) => project(`p${i}`, `Project ${i}`)), chats: [] }))
  expect(screen.queryByRole("treeitem", { name: /Project 6/ })).toBeNull()
  fireEvent.click(within(screen.getByRole("tree", { name: "Projects and chats" })).getByRole("treeitem", { name: "Show 2 more projects" }))
  expect(screen.getByRole("treeitem", { name: /Project 6/ })).toBeTruthy()
})

test("New channel and New project open their dialogs", async () => {
  show()
  const add = (what: string) => {
    fireEvent.click(screen.getByRole("button", { name: what }))
  }
  add("New channel")
  expect(await screen.findByRole("dialog", { name: "New channel" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  add("New project")
  expect(await screen.findByRole("dialog", { name: "New project" })).toBeTruthy()
})
