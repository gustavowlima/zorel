import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { MemoryRouter, Route, Routes } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { agent, ask, chat, project, routine, status, suggestion, task } from "./fixtures"
import type { ChatStatus } from "./types"

const e = vi.hoisted(() => {
  const fn = () => vi.fn()
  return {
    open: fn(), closed: fn(), chats: fn(), projects: fn(), routines: fn(), approvals: fn(), suggestions: fn(), close: fn(), remove: fn(), create: fn(), start: fn(),
    startSuggestion: fn(), hideSuggestion: fn(), setting: fn(), setSetting: fn(), agents: fn(), running: fn(), push: { current: undefined as undefined | ((s: ChatStatus) => void) }
  }
})

vi.mock("../../engine", () => ({
  engine: {
    changes: () => () => {},
    agents: { list: e.agents },
    settings: { suggestions: e.setting, setSuggestions: e.setSetting },
    tasks: {
      open: e.open, closed: e.closed, chats: e.chats, projects: e.projects, routines: e.routines, approvals: e.approvals, suggestions: e.suggestions, runningWaits: e.running,
      close: e.close, remove: e.remove, create: e.create, start: e.start, startSuggestion: e.startSuggestion, hideSuggestion: e.hideSuggestion,
      statuses: (cb: (s: ChatStatus) => void) => {
        e.push.current = cb
        return () => {}
      }
    }
  }
}))

vi.mock("../chat/chat-screen", () => ({ ChatScreen: ({ chatId }: { chatId: string }) => <p>work of {chatId}</p> }))

import Tasks from "./index"

beforeEach(() => {
  setLocale("en")
  localStorage.clear()
  e.open.mockResolvedValue([])
  e.closed.mockResolvedValue([])
  e.chats.mockResolvedValue([chat({ id: "c1", agentIds: ["a2", "a1"] })])
  e.projects.mockResolvedValue([project("p1", "Website")])
  e.routines.mockResolvedValue([])
  e.approvals.mockResolvedValue([])
  e.running.mockResolvedValue([])
  e.suggestions.mockResolvedValue([])
  e.setting.mockResolvedValue({ enabled: false })
  e.setSetting.mockResolvedValue({ enabled: true })
  e.agents.mockResolvedValue([agent("a1"), agent("a2")])
  e.close.mockResolvedValue(task())
  e.start.mockResolvedValue(task())
  e.remove.mockResolvedValue(undefined)
  e.hideSuggestion.mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const show = () =>
  render(
    <MemoryRouter initialEntries={["/tasks"]}>
      <Routes>
        <Route path="tasks" element={<Tasks />} />
        <Route path="chat/:id" element={<p>chat opened</p>} />
      </Routes>
    </MemoryRouter>
  )

test("a task in your turn offers Review, with Mark as done in its menu, and the others nothing but their state", async () => {
  e.open.mockResolvedValue([task({ id: "t1", outcome: "done" }), task({ id: "t2", taskChatId: "tc2" })])
  show()
  const yours = await screen.findByTestId("task-row-t1")
  expect(within(yours).getByRole("button", { name: "Review" })).toBeTruthy()
  expect(within(yours).getByRole("status").textContent).toBe("Your turn")
  const other = screen.getByTestId("task-row-t2")
  expect(within(other).queryByRole("button", { name: "Review" })).toBeNull()
  expect(within(other).getByRole("status").textContent).toBe("To do")
  fireEvent.click(within(yours).getByRole("button", { name: "More actions for Do it" }))
  expect(await screen.findByRole("menuitem", { name: "Mark as done" })).toBeTruthy()
})

test("a task that waits, for a command its agent left running or for a teammate, is under In progress and says for what", async () => {
  e.open.mockResolvedValue([task({ id: "t1", taskChatId: "tc1" }), task({ id: "t2", taskChatId: "tc2" }), task({ id: "t3", taskChatId: "tc3" })])
  e.running.mockResolvedValue([{ id: "w1", chatId: "tc1", agentId: "a1", command: "bun test", why: "Test suite", state: "running", exitCode: null, until: null, startedAt: 1, endedAt: null }])
  show()
  const group = await screen.findByRole("region", { name: "In progress" })
  expect(within(group).getByTestId("task-row-t1").textContent).toContain("waits for: test suite")
  act(() => e.push.current?.(status({ chatId: "tc3", state: "idle", waits: [{ agentId: "a1", on: ["a2"], taskChatId: null }] })))
  expect(within(group).getByTestId("task-row-t3").textContent).toContain("waits for: a2")
  expect(within(screen.getByRole("region", { name: "To do" })).getByTestId("task-row-t2")).toBeTruthy()
})

test("a task that waits for a time says until when", async () => {
  e.open.mockResolvedValue([task({ id: "t1", taskChatId: "tc1" })])
  // Built from this computer's own calendar, so it reads the same in any zone, and is never today.
  e.running.mockResolvedValue([{ id: "w1", chatId: "tc1", agentId: "a1", command: "", why: "Look again", state: "running", exitCode: null, until: new Date(2020, 2, 4, 14, 30).getTime(), startedAt: 1, endedAt: null }])
  show()
  const group = await screen.findByRole("region", { name: "In progress" })
  expect(within(group).getByTestId("task-row-t1").textContent).toMatch(/waits until Mar 4 at 02:30\sPM/)
  expect(group.textContent).not.toContain("Look again")
})

test("the groups come in priority order and the closed ones only on All", async () => {
  e.open.mockResolvedValue([task({ id: "q" }), task({ id: "n", taskChatId: "tcn" }), task({ id: "b", outcome: "blocked", taskChatId: "tcb" })])
  e.approvals.mockResolvedValue([ask("tcn")])
  e.closed.mockResolvedValue([task({ id: "d", closed: "done", closedAt: Date.now() - 1000 })])
  show()
  await screen.findByTestId("task-row-q")
  const names = screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"))
  expect(names).toEqual(["Waiting for you", "To do"])
  expect(screen.getAllByTestId(/task-row-/).map((row) => row.dataset.testid)).toEqual(["task-row-n", "task-row-b", "task-row-q"])
  expect(screen.queryByTestId("task-row-d")).toBeNull()
  fireEvent.click(screen.getByRole("tab", { name: "All" }))
  const done = await screen.findByRole("button", { name: /Done|Completed/ })
  expect(screen.queryByTestId("task-row-d")).toBeNull() // folded
  fireEvent.click(done)
  expect(screen.getByTestId("task-row-d")).toBeTruthy()
})

test("a planned task starts from its row, and Mark as done closes", async () => {
  e.open.mockResolvedValue([task({ id: "plan", taskChatId: null }), task({ id: "t1", outcome: "done" })])
  show()
  fireEvent.click(await screen.findByRole("button", { name: "Start" }))
  await waitFor(() => expect(e.start).toHaveBeenCalledWith("plan"))
  fireEvent.click(within(screen.getByTestId("task-row-t1")).getByRole("button", { name: "More actions for Do it" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Mark as done" }))
  await waitFor(() => expect(e.close).toHaveBeenCalledWith("t1", "done"))
})

test("a task says what counts as done: how much is proven on its row, each item with its proof when open", async () => {
  e.open.mockResolvedValue([task({ checks: [{ text: "Tests pass", proof: "14 pass" }, { text: "Page opens", proof: null }] })])
  show()
  fireEvent.click(await screen.findByRole("button", { name: /1 of 2 proven/ }))
  const list = await screen.findByRole("region", { name: "Done when" })
  expect(within(list).getAllByRole("listitem").map((i) => i.textContent)).toEqual(["Tests pass14 pass", "Page opensNo proof yet"])
})

test("a click on a row opens the task beside the list, with its own chat; Open chat leaves for it", async () => {
  e.open.mockResolvedValue([task({ id: "t1" })])
  show()
  fireEvent.click(await screen.findByText("Do it"))
  const panel = await screen.findByRole("complementary", { name: "Task: Do it" })
  expect(await within(panel).findByText("work of tc1")).toBeTruthy()
  expect(screen.getByTestId("task-row-t1").querySelector("[aria-current]")).toBeTruthy()
  fireEvent.click(within(panel).getByRole("button", { name: "Open chat" }))
  expect(await screen.findByText("chat opened")).toBeTruthy()
})

test("a planned task shows the text it will start with, and starts from there; Escape closes it", async () => {
  e.open.mockResolvedValue([task({ id: "t1", taskChatId: null, detail: "Use the new price list" })])
  show()
  fireEvent.click(await screen.findByText("Do it"))
  const panel = await screen.findByRole("complementary", { name: "Task: Do it" })
  expect(within(panel).getByText("Use the new price list")).toBeTruthy()
  fireEvent.click(within(panel).getByRole("button", { name: "Start" }))
  expect(e.start).toHaveBeenCalledWith("t1")
  fireEvent.keyDown(panel, { key: "Escape" })
  await waitFor(() => expect(screen.queryByRole("complementary", { name: "Task: Do it" })).toBeNull())
})

test("a status that arrives moves the task to In progress", async () => {
  e.open.mockResolvedValue([task({ id: "t1" })])
  show()
  await screen.findByTestId("task-row-t1")
  expect(screen.getByRole("region", { name: "To do" })).toBeTruthy()
  act(() => e.push.current?.(status({ label: "Ana is writing" })))
  expect(await screen.findByRole("region", { name: "In progress" })).toBeTruthy()
  expect(screen.getByText(/Ana is writing/)).toBeTruthy()
})

test("no tasks says so and offers a new one; a failed read says so and retries", async () => {
  show()
  expect(await screen.findByText("No open tasks")).toBeTruthy()
  expect(screen.getAllByRole("button", { name: "New task" })).toHaveLength(2) // the top bar and the empty state
  cleanup()
  e.open.mockRejectedValueOnce(new Error("down"))
  show()
  expect(await screen.findByRole("alert")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  expect(await screen.findByText("No open tasks")).toBeTruthy()
})

test("Scheduled lists the enabled routines, soonest first", async () => {
  e.routines.mockResolvedValue([routine({ id: "r2", name: "Later", nextRunAt: 3_000_000_000_000 }), routine({ id: "r1", name: "Sooner", nextRunAt: 2_000_000_000_000 }), routine({ id: "r3", name: "Off", enabled: false })])
  show()
  fireEvent.click(await screen.findByRole("tab", { name: "Scheduled" }))
  const titles = (await screen.findAllByText(/Sooner|Later|Off/)).map((n) => n.textContent)
  expect(titles).toEqual(["Sooner", "Later"])
})

// ---- the board ----

const dataTransfer = () => {
  const data: Record<string, string> = {}
  return { setData: (k: string, v: string) => {
      data[k] = v
    }, getData: (k: string) => data[k] ?? "", setDragImage: vi.fn(), effectAllowed: "" }
}
const board = async () => {
  localStorage.setItem("zorel.tasksView", "board")
  show()
  return screen.findByTestId("tasks-col-done")
}

test("a card dragged to Done closes it, and a closed one dragged to a live column reopens it", async () => {
  e.open.mockResolvedValue([task({ id: "t1" })])
  e.closed.mockResolvedValue([task({ id: "d", closed: "done", closedAt: Date.now() - 1000 })])
  const done = await board()
  const card = screen.getByTestId("task-card-t1")
  const dt = dataTransfer()
  expect(screen.getByRole("status").textContent).toContain("Open statuses update automatically")
  expect(card.hasAttribute("draggable")).toBe(false)
  fireEvent.dragStart(within(card).getByTitle("Drag to Done to close the task."), { dataTransfer: dt })
  expect(screen.getByTestId("tasks-col-todo").dataset.drop).toBe("dim")
  expect(done.dataset.drop).toBe("takes")
  fireEvent.drop(done, { dataTransfer: dt })
  await waitFor(() => expect(e.close).toHaveBeenCalledWith("t1", "done"))

  const dt2 = dataTransfer()
  fireEvent.dragStart(within(screen.getByTestId("task-card-d")).getByTitle("Drag to any open column to reopen the task."), { dataTransfer: dt2 })
  fireEvent.drop(screen.getByTestId("tasks-col-todo"), { dataTransfer: dt2 })
  await waitFor(() => expect(e.close).toHaveBeenCalledWith("d", null))
})

test("an open card dropped on another live column springs back and says why", async () => {
  e.open.mockResolvedValue([task({ id: "t1" })])
  await board()
  const dt = dataTransfer()
  fireEvent.dragStart(within(screen.getByTestId("task-card-t1")).getByTitle("Drag to Done to close the task."), { dataTransfer: dt })
  fireEvent.drop(screen.getByTestId("tasks-col-doing"), { dataTransfer: dt })
  expect((await screen.findByRole("status")).textContent).toContain("Columns follow what the agent is doing")
  expect(e.close).not.toHaveBeenCalled()
  expect(screen.getByTestId("task-card-t1").hasAttribute("data-back")).toBe(true)
})

test("a column draws 20 cards and the rest are behind See all", async () => {
  e.open.mockResolvedValue(Array.from({ length: 23 }, (_, i) => task({ id: `t${i}`, taskChatId: null })))
  const done = await board()
  expect(within(screen.getByTestId("tasks-col-todo")).getAllByTestId(/task-card-/)).toHaveLength(20)
  expect(done).toBeTruthy()
  fireEvent.click(within(screen.getByTestId("tasks-col-todo")).getByRole("button", { name: "See all" }))
  expect(await screen.findByTestId("task-row-t22")).toBeTruthy()
})

test("an empty column says so, and the card has a keyboard way to close", async () => {
  e.open.mockResolvedValue([task({ id: "t1" })])
  await board()
  expect(within(screen.getByTestId("tasks-col-doing")).getByText("No tasks")).toBeTruthy()
  fireEvent.click(within(screen.getByTestId("task-card-t1")).getByRole("button", { name: "More actions for Do it" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Mark as done" }))
  await waitFor(() => expect(e.close).toHaveBeenCalledWith("t1", "done"))
})

// ---- the task's menu ----

const names = async () => (await screen.findAllByRole("menuitem")).map((item) => item.textContent)

test("right-click anywhere on a row opens the app's menu with what the task allows; the menu key opens the same", async () => {
  e.open.mockResolvedValue([task({ id: "plan", title: "Plan it", taskChatId: null }), task({ id: "t1" })])
  show()
  const row = await screen.findByTestId("task-row-plan")
  expect(fireEvent.contextMenu(within(row).getByRole("status"))).toBe(false) // the browser's own menu stays away
  expect(await names()).toEqual(["Open chat", "Start", "Mark as done", "Delete"])
  fireEvent.click(screen.getByRole("menuitem", { name: "Start" }))
  await waitFor(() => expect(e.start).toHaveBeenCalledWith("plan"))
  expect(screen.queryByRole("menu")).toBeNull()

  const main = screen.getByText("Do it").closest("button")!
  fireEvent.keyDown(main, { key: "F10", shiftKey: true })
  expect(await names()).toEqual(["Open chat", "Mark as done", "Delete"]) // already started
  fireEvent.click(screen.getByRole("menuitem", { name: "Open chat" }))
  expect(await screen.findByText("chat opened")).toBeTruthy()
})

test("the row's ... button deletes only after the person confirms", async () => {
  e.open.mockResolvedValue([task({ id: "t1" })])
  show()
  const remove = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "More actions for Do it" }))
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }))
    return screen.findByRole("dialog", { name: "Delete this task?" })
  }
  fireEvent.click(within(await remove()).getByRole("button", { name: "Cancel" }))
  expect(e.remove).not.toHaveBeenCalled()
  const reads = e.open.mock.calls.length
  fireEvent.click(within(await remove()).getByRole("button", { name: "Delete" }))
  await waitFor(() => expect(e.remove).toHaveBeenCalledWith("t1"))
  await waitFor(() => expect(e.open.mock.calls.length).toBeGreaterThan(reads))
})

test("a board card has the same menu, and a closed one reopens from it", async () => {
  e.closed.mockResolvedValue([task({ id: "d", closed: "done", closedAt: Date.now() - 1000 })])
  await board()
  const card = screen.getByTestId("task-card-d")
  fireEvent.contextMenu(within(card).getByText("Do it"))
  expect(await names()).toEqual(["Open chat", "Reopen", "Delete"])
  fireEvent.click(screen.getByRole("menuitem", { name: "Reopen" }))
  await waitFor(() => expect(e.close).toHaveBeenCalledWith("d", null))
  expect(within(card).getByRole("button", { name: "More actions for Do it" })).toBeTruthy()
})

// ---- suggestions ----

test("Today asks about suggestions until they are answered, once", async () => {
  e.setting.mockResolvedValue({ enabled: null })
  show()
  fireEvent.click(await screen.findByRole("button", { name: "Turn on suggestions" }))
  expect(e.setSetting).toHaveBeenCalledWith(true)
  expect(screen.queryByRole("button", { name: "Turn on suggestions" })).toBeNull()
  cleanup()
  e.setting.mockResolvedValue({ enabled: false })
  show()
  await waitFor(() => expect(e.setting).toHaveBeenCalledTimes(2))
  expect(screen.queryByRole("button", { name: "Turn on suggestions" })).toBeNull()
})

test("a suggestion shows with its place and expiry, an expired one does not, Hide removes it, Start opens its chat", async () => {
  e.open.mockResolvedValue([task({ id: "t1" })])
  e.suggestions.mockResolvedValue([
    suggestion({ id: "s1", title: "Standup at 10:00", expiresAt: Date.now() + 12 * 60_000 }),
    suggestion({ id: "s2", title: "Gone", expiresAt: Date.now() - 1000 }),
    suggestion({ id: "s3", title: "Retro", detail: "with Ana", state: "open" })
  ])
  e.startSuggestion.mockResolvedValue({ chatId: "cx", taskId: "tx" })
  show()
  fireEvent.click(await screen.findByRole("tab", { name: /^Suggestions/ }))
  const row = await screen.findByTestId("suggestion-s1")
  expect(within(row).getByText(/Google Calendar · disappears in 1[23] min/)).toBeTruthy()
  expect(screen.queryByText("Gone")).toBeNull()
  fireEvent.click(within(screen.getByTestId("suggestion-s3")).getByRole("button", { name: "Hide" }))
  await waitFor(() => expect(screen.queryByTestId("suggestion-s3")).toBeNull())
  expect(e.hideSuggestion).toHaveBeenCalledWith("s3")
  fireEvent.click(within(row).getByRole("button", { name: "Start" }))
  await waitFor(() => expect(e.startSuggestion).toHaveBeenCalledWith("s1", "a2"))
  expect(await screen.findByText("chat opened")).toBeTruthy()
})

test("suggestions show only in their tab, and a refused Hide brings the row back", async () => {
  e.open.mockResolvedValue([task({ id: "t1" })])
  e.suggestions.mockResolvedValue([suggestion({ id: "s1" })])
  e.hideSuggestion.mockRejectedValue(new Error("no"))
  vi.spyOn(console, "error").mockImplementation(() => {})
  show()
  await screen.findByRole("tab", { name: "Suggestions (1)" })
  expect(screen.queryByTestId("suggestion-s1")).toBeNull()
  fireEvent.click(await screen.findByRole("tab", { name: /^Suggestions/ }))
  const row = await screen.findByTestId("suggestion-s1")
  fireEvent.click(within(row).getByRole("button", { name: "Hide" }))
  expect(await screen.findByTestId("suggestion-s1")).toBeTruthy()
  fireEvent.click(screen.getByRole("tab", { name: "All" }))
  await waitFor(() => expect(screen.queryByTestId("suggestion-s1")).toBeNull())
})

test("the search narrows the list by title, accents aside", async () => {
  e.open.mockResolvedValue([task({ id: "t1", title: "Página de frete" }), task({ id: "t2", title: "Banner" })])
  show()
  await screen.findByTestId("task-row-t2")
  fireEvent.click(screen.getByRole("button", { name: "Search tasks" }))
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "pagina" } })
  expect(screen.queryByTestId("task-row-t2")).toBeNull()
  expect(screen.getByTestId("task-row-t1")).toBeTruthy()
})

// ---- new task ----

test("the dialog posts the task from the channel's lead, planned, the title trimmed", async () => {
  e.open.mockResolvedValue([task({ id: "t1", chatId: "c1" })])
  e.create.mockResolvedValue(task({ id: "new", taskChatId: null }))
  show()
  await screen.findByTestId("task-row-t1")
  // The Channel filter makes "# launch" the default place.
  fireEvent.click(screen.getByRole("button", { name: "Filters" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "# launch" }))
  fireEvent.click(screen.getByRole("button", { name: "New task" }))
  const dialog = await screen.findByRole("dialog", { name: "New task" })
  fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "  Ship the release " } })
  fireEvent.click(within(dialog).getByRole("switch", { name: "Start now" }))
  fireEvent.click(within(dialog).getByRole("button", { name: "Create" }))
  await waitFor(() => expect(e.create).toHaveBeenCalledWith({ agentId: "a2", chatId: "c1", start: false, title: "Ship the release" }))
  expect(await screen.findByText("Task added to To do")).toBeTruthy()
})

test("a title that is empty stays in the dialog with its problem", async () => {
  show()
  fireEvent.click((await screen.findAllByRole("button", { name: "New task" }))[0]!)
  const dialog = await screen.findByRole("dialog", { name: "New task" })
  fireEvent.click(within(dialog).getByRole("button", { name: "Create" }))
  expect((await within(dialog).findByRole("alert")).textContent).toBe("Write a title of up to 200 characters.")
  expect(e.create).not.toHaveBeenCalled()
})

test("N opens the dialog, but not while typing in a field", async () => {
  show()
  await screen.findByText("No open tasks")
  fireEvent.keyDown(document.body, { key: "n" })
  expect(await screen.findByRole("dialog", { name: "New task" })).toBeTruthy()
})

test("N typed in a field does not open the dialog", async () => {
  show()
  await screen.findByText("No open tasks")
  const field = document.createElement("input")
  document.body.append(field)
  field.focus()
  fireEvent.keyDown(field, { key: "n" })
  expect(screen.queryByRole("dialog")).toBeNull()
  field.remove()
})

test("Mod+Enter sends the new task from its title field (Ctrl on Windows)", async () => {
  const platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32")
  try {
    e.open.mockResolvedValue([task({ id: "t1", chatId: "c1" })])
    e.create.mockResolvedValue(task({ id: "new", taskChatId: null }))
    show()
    await screen.findByTestId("task-row-t1")
    fireEvent.click(screen.getByRole("button", { name: "Filters" }))
    fireEvent.click(await screen.findByRole("menuitem", { name: "# launch" }))
    fireEvent.click(screen.getByRole("button", { name: "New task" }))
    const title = within(await screen.findByRole("dialog", { name: "New task" })).getByLabelText("Title")
    fireEvent.change(title, { target: { value: "Ship the release" } })
    fireEvent.keyDown(title, { key: "Enter", metaKey: true })
    expect(e.create).not.toHaveBeenCalled()
    fireEvent.keyDown(title, { key: "Enter", ctrlKey: true })
    await waitFor(() => expect(e.create).toHaveBeenCalledWith(expect.objectContaining({ title: "Ship the release" })))
  } finally {
    platform.mockRestore()
  }
})
