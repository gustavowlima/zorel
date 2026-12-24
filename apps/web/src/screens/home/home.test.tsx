import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { MemoryRouter, useLocation } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({
  changes: () => () => {},
  workspaces: { today: vi.fn(), routines: vi.fn(), activity: vi.fn(), createChat: vi.fn(), setChatAgents: vi.fn(), markRunsRead: vi.fn() },
  composer: { send: vi.fn(), models: vi.fn(), accounts: vi.fn() },
  chats: { memories: vi.fn() },
  artifacts: { list: vi.fn() },
  agenda: { list: vi.fn() }
}))
vi.mock("../../engine", () => ({ engine }))
const uploadFile = vi.hoisted(() => vi.fn())
vi.mock("../chat/composer/upload", () => ({ uploadFile }))

import { agent, approval, chat, project, shellData, status } from "../../shell/test-support"
import { ShellContext, type ShellData } from "../../shell/store"
import { clearResourceCache } from "../../state/resource"
import { savePersonName } from "../onboarding/prefs"
import Home from "./index"
import { greetingAt } from "./messages"

setLocale("en")
afterEach(cleanup)
const quiet = { from: 1, needs: [], found: [], quiet: 0 }
beforeEach(() => {
  clearResourceCache()
  for (const group of [engine.workspaces, engine.composer, engine.chats, engine.artifacts, engine.agenda]) for (const fn of Object.values(group)) fn.mockReset()
  uploadFile.mockReset()
  engine.composer.models.mockResolvedValue([{ id: "anthropic/claude", provider: "anthropic", kind: "api", available: true, hint: "" }])
  engine.composer.accounts.mockResolvedValue([])
  engine.chats.memories.mockResolvedValue([])
  engine.artifacts.list.mockResolvedValue([])
  engine.agenda.list.mockResolvedValue({ account: null, items: [] })
  engine.workspaces.today.mockResolvedValue(quiet)
  engine.workspaces.routines.mockResolvedValue([])
  engine.workspaces.activity.mockResolvedValue(undefined)
  engine.workspaces.createChat.mockResolvedValue({ id: "new" })
  engine.composer.send.mockResolvedValue({})
})

const Where = () => <output data-testid="where">{useLocation().pathname + useLocation().search}</output>
const show = (data: Partial<ShellData> = {}, at = "/") =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <ShellContext.Provider value={shellData({ agents: [agent("a1", "Ana")], chats: [chat("old", "Old", { agentIds: ["a1"] })], ...data })}>
        <Home />
        <Where />
      </ShellContext.Provider>
    </MemoryRouter>
  )

test("with nothing going on, a suggestion fills the box with an idea", async () => {
  show({ agents: [], chats: [] })
  await screen.findByRole("region", { name: "Suggestions" })
  fireEvent.click(screen.getByRole("button", { name: /^Summarize a document/ }))
  expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toContain("Summarize the attached document")
})

test("the person is told to be here, once", async () => {
  show()
  await waitFor(() => expect(engine.workspaces.activity).toHaveBeenCalledTimes(1))
})

test("sending creates the chat with who answers, sends the text and opens the chat", async () => {
  show()
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "  hello  " } })
  fireEvent.click(screen.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/chat/new"))
  expect(engine.workspaces.createChat).toHaveBeenCalledWith(expect.objectContaining({ projectId: null, model: "claude-cli/a1", agentIds: ["a1"], modelPinned: false }))
  expect(engine.composer.send).toHaveBeenCalledWith(expect.objectContaining({ chatId: "new", text: "hello", attachmentIds: [] }))
})

test("nobody to answer: Send waits and no line is shown", async () => {
  show({ agents: [], chats: [] })
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "hello" } })
  expect(screen.queryByText("Nobody is in this chat yet. Pick who answers.")).toBeNull()
  expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true)
  expect(engine.workspaces.createChat).not.toHaveBeenCalled()
})

test("an agent named with @ joins the new chat first", async () => {
  show({ agents: [agent("a1", "Ana"), agent("a2", "Bia")] })
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "@Bia help" } })
  fireEvent.click(screen.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(engine.workspaces.createChat).toHaveBeenCalledWith(expect.objectContaining({ agentIds: expect.arrayContaining(["a2"]) })))
})

test("files go up after the chat is made and before the message, as ids", async () => {
  const order: string[] = []
  engine.workspaces.createChat.mockImplementation(async () => (order.push("create"), { id: "new" }))
  uploadFile.mockImplementation(async () => (order.push("upload"), "att1"))
  engine.composer.send.mockImplementation(async () => (order.push("send"), {}))
  show()
  const file = new File(["x"], "a.txt", { type: "text/plain" })
  fireEvent.change(screen.getByTestId("composer-file-input"), { target: { files: [file] } })
  fireEvent.click(screen.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/chat/new"))
  expect(order).toEqual(["create", "upload", "send"])
  expect(engine.composer.send).toHaveBeenCalledWith(expect.objectContaining({ chatId: "new", attachmentIds: ["att1"] }))
})

test("an upload that fails keeps the text and the file, and says which file", async () => {
  uploadFile.mockRejectedValue(new Error("x"))
  show()
  fireEvent.change(screen.getByTestId("composer-file-input"), { target: { files: [new File(["x"], "a.txt")] } })
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "hello" } })
  fireEvent.click(screen.getByRole("button", { name: "Send" }))
  expect((await screen.findByRole("alert")).textContent).toContain("a.txt")
  expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("hello")
  expect(engine.composer.send).not.toHaveBeenCalled()
})

test("?agent picks who answers and ?project is honoured", async () => {
  const p = { ...project("p1", "Atlas"), agentIds: [] }
  show({ agents: [agent("a1", "Ana"), agent("a2", "Bia")], projects: [p] }, "/?agent=a2")
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "go" } })
  fireEvent.click(screen.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(engine.workspaces.createChat).toHaveBeenCalledWith(expect.objectContaining({ agentIds: ["a2"] })))
})

test("a send that fails keeps the message, and the retry goes on in the same chat", async () => {
  engine.composer.send.mockRejectedValueOnce(new Error("x"))
  show()
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "hello" } })
  fireEvent.click(screen.getByRole("button", { name: "Send" }))
  expect((await screen.findByRole("alert")).textContent).toBe("The message wasn't sent. It's back in the box.")
  fireEvent.click(screen.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/chat/new"))
  expect(engine.workspaces.createChat).toHaveBeenCalledTimes(1)
  expect(engine.composer.send).toHaveBeenCalledTimes(2)
})

test("with no agent the box says so before anything is sent, with the step that solves it", async () => {
  show({ agents: [] })
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "hello" } })
  expect(await screen.findByText("You have no agents yet.")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Send" }).hasAttribute("disabled")).toBe(true)
})

test("what needs you and what works now are sections with their counts", async () => {
  show({
    needsYou: [approval("ap1", { summary: "Open the page" })],
    statuses: new Map([["old", status("old", "running", { agentId: "a1" })]])
  })
  expect(await screen.findByRole("region", { name: "Pending" })).toBeTruthy()
  expect(screen.getByText("Open the page")).toBeTruthy()
  expect(screen.queryByRole("button", { name: /^See all/ })).toBeNull() // all of them are already here
  expect(screen.getByRole("region", { name: "Working now" })).toBeTruthy()
  expect(screen.getByText("Ana is working")).toBeTruthy()
  // The ideas stay under the sections, as the GPUI Home keeps them.
  expect(screen.getByRole("region", { name: "Suggestions" })).toBeTruthy()
})

test("until the lists arrive the sections show loading, never all clear", () => {
  show({ loaded: false })
  expect(screen.getByRole("region", { name: "Pending" }).querySelector("[aria-busy]")).toBeTruthy()
  expect(screen.queryByText("Nothing pending")).toBeNull()
})

test("lists that could not be read say so once, with a way to try again, and the box stays", () => {
  const reload = vi.fn()
  show({ agents: [], chats: [], loaded: false, failed: "503 Service Unavailable: service unavailable", reload })
  expect(screen.getByLabelText("Message")).toBeTruthy()
  expect(screen.queryByRole("heading", { name: "Needs you" })).toBeNull()
  expect(screen.getByRole("alert").textContent).not.toContain("503")
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  expect(reload).toHaveBeenCalledTimes(1)
})

test("a brief that could not be read says so and tries again", async () => {
  engine.workspaces.today.mockRejectedValueOnce(new Error("x"))
  show({ needsYou: [approval("ap1")] })
  expect((await screen.findByText("Couldn't load right now.")).closest("[role=alert]")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  await waitFor(() => expect(engine.workspaces.today).toHaveBeenCalledTimes(2))
})

test("a project's new chat has no ideas and no list to pick up from, and its crew answers", async () => {
  const p = { ...project("p1", "Atlas"), agentIds: ["a1"] }
  show({ projects: [p] }, "/?project=p1")
  expect(screen.queryByRole("region", { name: "Suggestions" })).toBeNull()
  expect(screen.queryByRole("region", { name: "Pick up where you left off" })).toBeNull()
  expect(screen.getByText("Ana answers")).toBeTruthy()
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "go" } })
  fireEvent.click(screen.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(engine.workspaces.createChat).toHaveBeenCalledWith(expect.objectContaining({ projectId: "p1", agentIds: ["a1"] })))
})


test("tasks, chats and artifacts are one list, the latest first; a task stands for its own chat", async () => {
  const now = Date.now()
  engine.artifacts.list.mockResolvedValue([{ id: "ar1", title: "Q4 plan", kind: "document", excerpt: "", updatedAt: now - 60_000 }])
  show({
    chats: [chat("old", "Old", { agentIds: ["a1"], createdAt: 1, lastAt: now - 120_000 }), chat("t-chat", "The task's chat", { agentIds: ["a1"], lastAt: now })],
    tasks: [{ id: "t1", title: "Fix billing", agentId: "a1", chatId: "old", taskChatId: "t-chat", createdAt: now, updatedAt: now }] as never
  })
  await screen.findByRole("button", { name: /^Q4 plan/ })
  const list = screen.getByRole("region", { name: "Pick up where you left off" })
  expect([...list.querySelectorAll("button")].map((b) => b.textContent?.match(/Fix billing|Q4 plan|Old|The task's chat/)?.[0])).toEqual(["Fix billing", "Q4 plan", "Old"])
  fireEvent.click(screen.getByRole("button", { name: /^Q4 plan/ }))
  await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/artifacts/ar1"))
})

test("a meeting soon offers its agenda as the first idea, filling the box", async () => {
  engine.agenda.list.mockResolvedValue({ account: null, items: [{ id: "m1", kind: "meeting", title: "Planning", start: Date.now() + 3_600_000, end: Date.now() + 7_200_000 }] })
  show()
  fireEvent.click(await screen.findByRole("button", { name: /^Prepare the agenda for Planning/ }))
  await waitFor(() => expect((screen.getByRole("textbox") as HTMLElement).textContent).toContain("Planning"))
})

test("suggestions follow what happened, not the general ideas; what waits is in its own section, and who answers isn't offered", async () => {
  engine.artifacts.list.mockResolvedValue([{ id: "ar1", title: "Q4 plan", kind: "document", excerpt: "", updatedAt: Date.now() }])
  show({ needsYou: [approval("ap1", { summary: "Open the page" })] })
  expect(await screen.findByRole("button", { name: /^Improve Q4 plan/ })).toBeTruthy()
  expect(screen.queryByRole("button", { name: /^Summarize a document/ })).toBeNull()
  expect(screen.queryByRole("button", { name: /^Review:|^Ask Ana/ })).toBeNull()
})

test("nothing to go back to: the list isn't drawn", async () => {
  show({ chats: [] })
  await waitFor(() => expect(screen.queryByRole("region", { name: "Pick up where you left off" })).toBeNull())
  expect(screen.getByRole("region", { name: "Suggestions" })).toBeTruthy()
})

test("the greeting follows the hour, and the line under it says who answers", () => {
  expect([4, 5, 11, 12, 17, 18].map(greetingAt)).toEqual(["evening", "morning", "morning", "afternoon", "afternoon", "evening"])
  savePersonName("Rui")
  show()
  expect(screen.getByRole("heading", { name: /^Good \w+, Rui$/ })).toBeTruthy()
  expect(screen.getByText(/Ana answers\.$/)).toBeTruthy()
  cleanup()
  savePersonName("")
  show()
  expect(screen.getByRole("heading", { name: "What are we working on?" })).toBeTruthy()
})
