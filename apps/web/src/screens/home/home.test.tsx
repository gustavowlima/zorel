import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { MemoryRouter, useLocation, useNavigate } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({
  changes: () => () => {},
  workspaces: { chats: vi.fn(), today: vi.fn(), routines: vi.fn(), activity: vi.fn(), createChat: vi.fn(), setChatAgents: vi.fn(), markRunsRead: vi.fn(), paused: vi.fn(), setPaused: vi.fn() },
  composer: { send: vi.fn(), models: vi.fn(), accounts: vi.fn() },
  chats: { memories: vi.fn() },
  artifacts: { list: vi.fn() },
  agenda: { list: vi.fn() },
  routines: { week: vi.fn() }
}))
vi.mock("../../engine", () => ({ engine }))
const uploadFile = vi.hoisted(() => vi.fn())
vi.mock("../chat/composer/upload", () => ({ uploadFile }))

import { agent, approval, chat, project, shellData, status, task } from "../../shell/test-support"
import { ShellContext, type ShellData } from "../../shell/store"
import { clearResourceCache } from "../../state/resource"
import { savePersonName } from "../onboarding/prefs"
import Home from "./index"
import { greetingAt } from "./messages"
import { forgetAll } from "./memory"

setLocale("en")
afterEach(cleanup)
const quiet = { from: 1, needs: [], found: [], quiet: 0 }
beforeEach(() => {
  clearResourceCache()
  for (const group of [engine.workspaces, engine.composer, engine.chats, engine.artifacts, engine.agenda, engine.routines]) for (const fn of Object.values(group)) fn.mockReset()
  uploadFile.mockReset()
  forgetAll()
  engine.composer.models.mockResolvedValue([{ id: "anthropic/claude", provider: "anthropic", kind: "api", available: true, hint: "" }])
  engine.composer.accounts.mockResolvedValue([])
  engine.chats.memories.mockResolvedValue([])
  engine.artifacts.list.mockResolvedValue([])
  engine.agenda.list.mockResolvedValue({ account: null, items: [] })
  engine.workspaces.today.mockResolvedValue(quiet)
  engine.workspaces.routines.mockResolvedValue([])
  engine.workspaces.activity.mockResolvedValue(undefined)
  engine.routines.week.mockResolvedValue({ runs: [], planned: [] })
  engine.workspaces.paused.mockResolvedValue(false)
  engine.workspaces.chats.mockResolvedValue([chat("new", "New", { agentIds: ["a1"] })])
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
  fireEvent.click(screen.getByRole("button", { name: "Summarize a document" }))
  expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("Summarize the document in five points and highlight pending decisions.")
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
  expect(engine.composer.send.mock.calls[0]![0].clientId).toBe(engine.composer.send.mock.calls[1]![0].clientId)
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
  expect(await screen.findByRole("region", { name: "Waiting on you" })).toBeTruthy()
  expect(screen.getByText("Open the page")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Open the inbox" })).toBeTruthy()
  expect(screen.getByRole("region", { name: "Working now" })).toBeTruthy()
  expect(screen.getByText("Ana is working")).toBeTruthy()
  // The ideas stay under the sections, as the GPUI Home keeps them.
  expect(screen.getByRole("region", { name: "Suggestions" })).toBeTruthy()
})

test("until the lists arrive the sections show loading, never all clear", () => {
  show({ loaded: false })
  expect(screen.getByRole("region", { name: "Waiting on you" }).querySelector("[aria-busy]")).toBeTruthy()
  expect(screen.queryByText("Nothing pending")).toBeNull()
})

test("lists that could not be read say so once, with a way to try again, and the box stays", () => {
  const reload = vi.fn()
  show({ agents: [], chats: [], loaded: false, failed: "503 Service Unavailable: service unavailable", reload })
  expect(screen.getByLabelText("Message")).toBeTruthy()
  expect(screen.queryByRole("heading", { name: "Waiting on you" })).toBeNull()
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
  expect(screen.queryByRole("region", { name: "Continue" })).toBeNull()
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
  const list = screen.getByRole("region", { name: "Continue" })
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

test("contextual suggestions come first; what waits is in its own section, and who answers isn't offered", async () => {
  engine.artifacts.list.mockResolvedValue([{ id: "ar1", title: "Q4 plan", kind: "document", excerpt: "", updatedAt: Date.now() }])
  show({ needsYou: [approval("ap1", { summary: "Open the page" })] })
  expect(await screen.findByRole("button", { name: "Improve Q4 plan" })).toBeTruthy()
  const ideas = screen.getByRole("region", { name: "Suggestions" }).querySelectorAll("button")
  expect(ideas).toHaveLength(1)
  expect(ideas[0]?.textContent).toContain("Improve Q4 plan")
  expect(screen.queryByRole("button", { name: "Summarize a document" })).toBeNull()
  expect(screen.queryByRole("button", { name: /^Review:|^Ask Ana/ })).toBeNull()
})

test("approvals and delivered work precede suggestions and a review opens the task only once", async () => {
  show({
    needsYou: [approval("question", { kind: "question", summary: "Which date?" })],
    tasks: [task("ready", { title: "Check the budget", taskChatId: "budget" })],
    chats: [chat("budget", "Budget chat")]
  })
  const review = await screen.findByRole("region", { name: "Waiting on you" })
  expect(review.compareDocumentPosition(screen.getByRole("region", { name: "Suggestions" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.getByRole("button", { name: /Which date.*Answer/ })).toBeTruthy()
  expect(screen.queryByText("Budget chat")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: /Check the budget.*Review/ }))
  await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/chat/budget"))
})

test("a pending row opens that request, not just the inbox", async () => {
  show({ needsYou: [approval("ap1", { summary: "Open the page" }), approval("ap2", { summary: "Run it" })] })
  fireEvent.click(await screen.findByRole("button", { name: /^Run it/ }))
  expect(screen.getByTestId("where").textContent).toBe("/inbox?approval=ap2")
})

test("nothing to go back to: the list isn't drawn", async () => {
  show({ chats: [] })
  await waitFor(() => expect(screen.queryByRole("region", { name: "Continue" })).toBeNull())
  expect(screen.getByRole("region", { name: "Suggestions" })).toBeTruthy()
})

test("the greeting follows the hour", () => {
  expect([4, 5, 11, 12, 17, 18].map(greetingAt)).toEqual(["evening", "morning", "morning", "afternoon", "afternoon", "evening"])
  savePersonName("Rui")
  show()
  expect(screen.getByRole("heading", { name: /^Good \w+, Rui\.$/ })).toBeTruthy()
  cleanup()
  savePersonName("")
  show()
  expect(screen.getByRole("heading", { name: "What are we working on?" })).toBeTruthy()
})

const projects = [{ ...project("p1", "Atlas"), agentIds: ["a1"] }, { ...project("p2", "Boreal"), agentIds: ["a1"] }]
const Go = () => {
  const navigate = useNavigate()
  return <>{["p1", "p2"].map((id) => <button key={id} type="button" onClick={() => navigate(`/?project=${id}`)}>go {id}</button>)}</>
}
const showProjects = () =>
  render(
    <MemoryRouter initialEntries={["/?project=p1"]}>
      <ShellContext.Provider value={shellData({ agents: [agent("a1", "Ana")], chats: [], projects })}>
        <Home />
        <Go />
        <Where />
      </ShellContext.Provider>
    </MemoryRouter>
  )
const message = () => screen.getByLabelText("Message") as HTMLTextAreaElement
const write = (value: string) => fireEvent.change(message(), { target: { value } })
const attach = (name: string) => fireEvent.change(screen.getByTestId("composer-file-input"), { target: { files: [new File(["x"], name)] } })
const goTo = (id: string) => fireEvent.click(screen.getByRole("button", { name: `go ${id}` }))

test("each project keeps its own text and files across switches", () => {
  showProjects()
  write("for atlas")
  attach("atlas.txt")
  goTo("p2")
  expect(message().value).toBe("")
  expect(screen.queryByText("atlas.txt")).toBeNull()
  write("for boreal")
  attach("boreal.txt")
  goTo("p1")
  expect(message().value).toBe("for atlas")
  expect(screen.getByText("atlas.txt")).toBeTruthy()
  expect(screen.queryByText("boreal.txt")).toBeNull()
  goTo("p2")
  expect(message().value).toBe("for boreal")
  expect(screen.getByText("boreal.txt")).toBeTruthy()
  expect(screen.queryByText("atlas.txt")).toBeNull()
})

test("a send that fails after a switch goes back to its own project, with what was written there since", async () => {
  let fail = (_: Error) => {}
  engine.workspaces.createChat.mockResolvedValueOnce({ id: "atlas-chat" }).mockResolvedValue({ id: "boreal-chat" })
  engine.composer.send.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
  showProjects()
  write("first")
  fireEvent.click(screen.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(engine.composer.send).toHaveBeenCalledTimes(1))
  write("second")
  goTo("p2")
  write("for boreal")
  await act(async () => fail(new Error("x")))
  expect(message().value).toBe("for boreal")
  expect(screen.queryByRole("alert")).toBeNull()
  goTo("p1")
  expect(message().value).toBe("first\n\nsecond")
  goTo("p2")
  fireEvent.click(screen.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/chat/boreal-chat"))
  expect(engine.composer.send).toHaveBeenLastCalledWith(expect.objectContaining({ chatId: "boreal-chat", text: "for boreal" }))
})

test.each([
  ["en", "Describe what you need done", "Talk to the team, or call someone with @"],
  ["pt-BR", "Descreva o que você precisa fazer", "Fale com o time, ou chame alguém com @"]
] as const)("%s: the box speaks of a team only when there is an agent", (locale, none, team) => {
  setLocale(locale)
  try {
    show({ agents: [], chats: [] })
    expect(screen.getByRole("textbox").getAttribute("placeholder")).toBe(none)
    cleanup()
    show()
    expect(screen.getByRole("textbox").getAttribute("placeholder")).toBe(team)
  } finally {
    setLocale("en")
  }
})

test("Home left and opened again before the send fails: the box on screen gets it back, with what was written since", async () => {
  let fail = (_: Error) => {}
  engine.composer.send.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
  const first = show()
  write("first")
  attach("a.txt")
  uploadFile.mockResolvedValue("att1")
  fireEvent.click(screen.getByRole("button", { name: "Send" }))
  await waitFor(() => expect(engine.composer.send).toHaveBeenCalledTimes(1))
  first.unmount()
  show()
  write("second")
  attach("b.txt")
  await act(async () => fail(new Error("x")))
  expect(message().value).toBe("first\n\nsecond")
  expect(screen.getByText("a.txt")).toBeTruthy()
  expect(screen.getByText("b.txt")).toBeTruthy()
  expect(screen.getByRole("alert").textContent).toBe("The message wasn't sent. It's back in the box.")
  write("first\n\nsecond, edited")
  cleanup()
  show()
  expect(message().value).toBe("first\n\nsecond, edited")
  expect(screen.getByText("a.txt")).toBeTruthy()
})

const send = () => fireEvent.click(screen.getByRole("button", { name: "Send" }))
const failOnce = async (data: Partial<ShellData> = {}) => {
  engine.composer.send.mockRejectedValueOnce(new Error("x"))
  const view = show(data)
  write("hello")
  send()
  await screen.findByRole("alert")
  view.unmount()
}
const sent = () => waitFor(() => expect(screen.getByTestId("where").textContent).toMatch(/^\/chat\//))

test("a retry after Home is opened again goes on in the same chat, and success forgets it", async () => {
  await failOnce()
  const again = show()
  send()
  await sent()
  expect(engine.workspaces.createChat).toHaveBeenCalledTimes(1)
  expect(engine.composer.send).toHaveBeenLastCalledWith(expect.objectContaining({ chatId: "new", text: "hello" }))
  again.unmount()
  show()
  write("another")
  send()
  await sent()
  expect(engine.workspaces.createChat).toHaveBeenCalledTimes(2)
})

const pair = { agents: [agent("a1", "Ana"), agent("a2", "Bia")] }
test.each([
  ["recipients", pair, pair, "@Bia hello"],
  ["model", {}, { agents: [{ ...agent("a1", "Ana"), model: "claude-cli/other" }] }, "hello"]
])("a retry with other %s makes its own chat", async (_, before, after, text) => {
  await failOnce(before)
  show(after)
  write(text)
  send()
  await sent()
  expect(engine.workspaces.createChat).toHaveBeenCalledTimes(2)
})

test("a different message discards the old retry, even for the same model and agents", async () => {
  await failOnce()
  show()
  write("unrelated")
  send()
  await sent()
  expect(engine.workspaces.createChat).toHaveBeenCalledTimes(2)
  expect(engine.composer.send.mock.calls[0]![0].clientId).not.toBe(engine.composer.send.mock.calls[1]![0].clientId)
})

test("a chat deleted on another device is not reused", async () => {
  await failOnce()
  engine.workspaces.chats.mockResolvedValue([])
  engine.workspaces.createChat.mockResolvedValue({ id: "replacement" })
  show()
  send()
  await sent()
  expect(engine.composer.send).toHaveBeenLastCalledWith(expect.objectContaining({ chatId: "replacement" }))
})

test("retrying a failed send reuses the attachment and the client id", async () => {
  engine.composer.send.mockRejectedValueOnce(new Error("lost reply"))
  uploadFile.mockResolvedValue("uploaded")
  show()
  attach("brief.txt")
  send()
  await screen.findByRole("alert")
  send()
  await sent()
  expect(uploadFile).toHaveBeenCalledTimes(1)
  expect(engine.composer.send.mock.calls[1]![0]).toEqual(engine.composer.send.mock.calls[0]![0])
})

test("a failed request and later attachments stay visible until the user resolves the limit", async () => {
  let fail = (_: Error) => {}
  engine.composer.send.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }))
  uploadFile.mockResolvedValue("uploaded")
  show()
  for (let i = 0; i < 10; i++) attach(`${i}.txt`)
  send()
  await waitFor(() => expect(engine.composer.send).toHaveBeenCalledTimes(1))
  attach("extra.txt")
  await act(async () => fail(new Error("failed")))
  expect(screen.getByText(/at most 10 attachments/)).toBeTruthy()
  expect(screen.getByRole("button", { name: "Send" }).hasAttribute("disabled")).toBe(true)
  attach("other.txt")
  expect(screen.getByText("extra.txt")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Remove extra.txt" }))
  expect(screen.getByRole("button", { name: "Send" }).hasAttribute("disabled")).toBe(false)
})

test("partial review failure keeps known checks and offers a retry", async () => {
  const retryReviews = vi.fn()
  const step = { routineId: "daily", runId: "run", stepId: "check", nodeId: "n", at: 1 }
  show({ retryReviews, reviews: [{ kind: "check", key: "check-run-check", step, at: 1 }] })
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  expect(retryReviews).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole("button", { name: /Open the run/ }))
  expect(screen.getByTestId("where").textContent).toBe("/routines/daily/runs/run")
})

test("the sixth chat is still offered when the five newer ones await review", async () => {
  const chats = Array.from({ length: 6 }, (_, i) => chat(`c${i}`, `Chat ${i}`, { lastAt: 6 - i }))
  show({ chats, tasks: chats.slice(0, 5).map((c) => task(c.id, { chatId: c.id })) })
  expect(await screen.findByRole("button", { name: /^Chat 5/ })).toBeTruthy()
})

test("a failed chat offers a direct way back rather than an unrelated prompt", async () => {
  show({ statuses: new Map([["old", status("old", "failed")]]) })
  fireEvent.click(await screen.findByRole("button", { name: "Resume the failed chat" }))
  expect(screen.getByTestId("where").textContent).toBe("/chat/old")
})

test("an unavailable recipient blocks even a mention of another agent", () => {
  show({}, "/?agent=gone")
  write("@Ana hello")
  expect(screen.getByText(/Your agent selection changed/)).toBeTruthy()
  expect(screen.getByRole("button", { name: "Send" }).hasAttribute("disabled")).toBe(true)
})

test("an old project link cannot start a personal conversation", () => {
  show({}, "/?project=gone")
  write("project only")
  expect(screen.getByText(/This project is unavailable/)).toBeTruthy()
  expect(screen.getByRole("button", { name: "Send" }).hasAttribute("disabled")).toBe(true)
})

test("the same failure in the brief is one line that says how many times, and opening it reads them all", async () => {
  const fail = (id: string) => ({ id, routineId: "r1", summary: "The run failed: x", outcome: "something", readAt: null, createdAt: Number(id), version: null })
  engine.workspaces.routines.mockResolvedValue([{ id: "r1", name: "Check the site", chatId: "old", agentId: "a1", enabled: true, nextRunAt: null }])
  engine.workspaces.today.mockResolvedValue({ from: 1, needs: [], found: ["1", "2", "3"].map(fail), quiet: 0 })
  engine.workspaces.markRunsRead.mockResolvedValue({})
  show()
  expect(await screen.findByText("failed 3 times")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: /Check the site/ }))
  expect(engine.workspaces.markRunsRead).toHaveBeenCalledWith(["1", "2", "3"])
})

test("who works, who is free, and Pause all", async () => {
  engine.workspaces.setPaused.mockResolvedValue(undefined)
  show({ agents: [agent("a1", "Ana"), agent("a2", "Bia")], statuses: new Map([["old", status("old", "running", { agentId: "a1" })]]) })
  expect(screen.getByText("Bia is free")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Pause all" }))
  expect(engine.workspaces.setPaused).toHaveBeenCalledWith(true)
  expect(await screen.findByRole("button", { name: "Resume" })).toBeTruthy()
})
