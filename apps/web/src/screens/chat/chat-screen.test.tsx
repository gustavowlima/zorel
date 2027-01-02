import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter } from "react-router"
import { ASK_TOOL_NAME, STEP_CUT } from "@zorel/client"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

// A real engine client over a fake transport: the test pushes the chat's events and reads what the screen sent.
const ctl = vi.hoisted(() => ({
  emit: (_event: unknown): void => {},
  rpcs: [] as Array<[string, unknown]>,
  requests: [] as Array<[string, string, unknown]>,
  answers: {} as Record<string, unknown>
}))
vi.mock("../../engine", async () => {
  const { createEngine } = await import("@zorel/client")
  return {
    engine: createEngine({
      request: async (method, path, body) => (ctl.requests.push([method, path, body]), ctl.answers[path] ?? []),
      rpc: async (tag, payload) => {
        ctl.rpcs.push([tag, payload])
        return tag === "send" ? { turnId: "t-new" } : tag === "approvals" ? (ctl.answers.approvals ?? []) : null
      },
      stream: (tag, _payload, onItem) => {
        if (tag === "subscribeChat") ctl.emit = onItem
        return () => {}
      }
    })
  }
})

import { ShellProvider } from "../../shell/store"
import { clearResourceCache } from "../../state/resource"
import { ChatScreen } from "./chat-screen"
import { pastFolder } from "./rows/request-card"

const chat = { id: "c1", projectId: null, agentIds: ["a1", "a2"], title: "Checkout", parentId: null, accountId: null, effort: null, access: null, model: "claude-cli/sonnet", modelPinned: false, summary: "", summaryUntil: 0, learnedUntil: 0, position: null, worktree: null, agentWorktrees: {}, resumeAt: null, preview: null, lastAt: 1, visibility: "private", people: [], createdAt: 0 }
const agent = (id: string, name: string) => ({ id, name, title: "", description: "", instructions: "", model: "claude-cli/sonnet", accountId: null, effort: null, failover: [], access: "workspace", permissions: { web: true, browser: true, grants: {}, always: [] }, archivedAt: null, tokenBudget: null, budgetPeriod: "month", replyTokens: null, memory: "ask", knowledge: "read", createdAt: 0 })
const message = (id: string, over: Record<string, unknown> = {}) => ({ id, chatId: "c1", role: "assistant", text: "Hello there", agentId: "a1", model: "claude-cli/sonnet", error: null, steps: [], attachments: [], switches: [], turnId: `turn-${id}`, changes: [], revertedAt: null, accountId: null, cost: null, inputTokens: 0, outputTokens: 0, durationMs: null, roundOf: null, at: 1000, ...over })
const turn = (state: string, over: Record<string, unknown> = {}) => ({ id: "t1", chatId: "c1", agentId: "a1", model: "claude-cli/sonnet", accountId: null, clientId: null, state, startedAt: Date.now(), endedAt: null, firstTokenAt: null, error: null, usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0 }, ...over })
const status = { chatId: "c1", state: "idle", agentId: null, label: "", unread: false, updatedAt: 1 }
const snapshot = (messages: unknown[] = [], over: Record<string, unknown> = {}) => ({ _tag: "snapshot", snapshot: { messages, turns: [], partial: [], steps: [], approvals: [], status, ...over } })

const taskChat = { ...chat, id: "t1", agentIds: ["a2"], title: "Rex: Write the tests", parentId: "c1", createdAt: 1500 }

beforeEach(() => {
  setLocale("en")
  ctl.rpcs = []
  ctl.requests = []
  ctl.answers = { "/api/models": [{ id: "anthropic/claude", provider: "anthropic", kind: "api", available: true, hint: "" }], "/api/chats": [chat], "/api/agents": [agent("a1", "Ana"), agent("a2", "Rex")], "/api/chats/c1/context": { model: "claude-cli/sonnet", windowTokens: 200000, usedTokens: 50000, parts: [], messagesSinceSummary: 1, compactAfter: 80, lastInputTokens: null } }
  // jsdom has no layout: the list needs a viewport and row heights to mount rows.
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 600 })
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 800 })
  Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => 600 })
  Object.defineProperty(Element.prototype, "clientWidth", { configurable: true, get: () => 800 })
  HTMLElement.prototype.getBoundingClientRect = () => ({ width: 800, height: 600, top: 0, left: 0, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => ({}) })
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as never
  // ...and no scrolling methods: the list scrolls to the end when a question arrives.
  Element.prototype.scrollBy = () => {}
  Element.prototype.scrollTo = () => {}
})
afterEach(cleanup)

const open = async () => {
  render(<MemoryRouter><ChatScreen chatId="c1" /></MemoryRouter>)
  await screen.findByRole("heading", { name: "Checkout" })
}
const push = (event: unknown) => act(async () => { ctl.emit(event); await new Promise((r) => setTimeout(r, 40)) })

test("the history shows your message as a bubble and the reply with its agent's name", async () => {
  await open()
  await push(snapshot([message("m1", { role: "user", text: "Fix the checkout", agentId: null }), message("m2")]))
  expect(await screen.findByText("Fix the checkout")).toBeTruthy()
  expect(screen.getByText("Hello there")).toBeTruthy()
  expect(screen.getAllByText("Ana").length).toBeGreaterThan(0)
})

test("a long history mounts only the rows in view", async () => {
  await open()
  await push(snapshot(Array.from({ length: 300 }, (_, i) => message(`m${i}`, { text: `Reply number ${i}` }))))
  await waitFor(() => expect(screen.getAllByText(/Reply number/).length).toBeGreaterThan(0))
  expect(screen.getAllByText(/Reply number/).length).toBeLessThan(40)
  expect(screen.getByRole("log")).toBeTruthy()
  // The list opens at the tail: the last reply is there, the first is not mounted.
  expect(screen.getByText("Reply number 299")).toBeTruthy()
  expect(screen.queryByText("Reply number 0")).toBeNull()
})

test("an empty chat says how to start", async () => {
  await open()
  await push(snapshot())
  expect(await screen.findByText("Start the conversation")).toBeTruthy()
})

test("a streamed reply shows its words, then becomes its message and the Stop goes", async () => {
  await open()
  await push(snapshot([message("m1", { role: "user", text: "Hi", agentId: null })]))
  await push({ _tag: "turn-started", turn: turn("running") })
  await push({ _tag: "text", turnId: "t1", delta: "Good " })
  await push({ _tag: "text", turnId: "t1", delta: "day" })
  await waitFor(() => expect(screen.getByText("Good day")).toBeTruthy())
  expect(screen.getAllByRole("button", { name: "Stop" }).length).toBeGreaterThan(0)
  await push({ _tag: "turn-completed", turn: turn("completed"), message: message("m2", { text: "Good day", turnId: "t1" }) })
  await waitFor(() => expect(screen.queryByRole("button", { name: "Stop" })).toBeNull())
  expect(screen.getByText("Good day")).toBeTruthy()
})

test("a reply cut by the pause stays as paused, its command as interrupted and not failed, and goes on below the same words", async () => {
  const run = { id: "s9", turnId: "t1", kind: "run", title: "Deploy it", detail: "bun run deploy", tool: "run", files: [], status: "running", startedAt: 0, durationMs: null, changes: [], output: "" }
  await open()
  await push(snapshot([message("m1", { role: "user", text: "Ship it", agentId: null })]))
  await push({ _tag: "turn-started", turn: turn("running") })
  await push({ _tag: "text", turnId: "t1", delta: "Good " })
  await push({ _tag: "step-started", step: run })
  await push({ _tag: "step-finished", step: { ...run, status: "refused", output: `${STEP_CUT} It may or may not have taken effect.` } })
  await push({ _tag: "queued", turn: turn("queued") })
  expect(await screen.findByText("Paused")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Paused" }))
  expect(screen.getByText("interrupted")).toBeTruthy()
  expect(screen.queryByText(/failed|refused/)).toBeNull()
  await push({ _tag: "turn-started", turn: turn("running") })
  await waitFor(() => expect(screen.queryByText("Paused")).toBeNull())
  expect(screen.getByText("Good")).toBeTruthy()
})

const question = { id: "q1", chatId: "c1", turnId: "t1", stepId: null, agentId: "a1", kind: "question", tool: ASK_TOOL_NAME, summary: "Which port?", args: JSON.stringify({ options: ["3000", "8080"] }), cwd: null, alwaysKey: null, createdAt: 1, expiresAt: 2 }
const askStep = (over: Record<string, unknown> = {}) => ({ id: "s1", turnId: "t1", kind: "tool", title: "Which port?", detail: "", tool: ASK_TOOL_NAME, files: [], status: "ok", startedAt: 0, durationMs: 10, changes: [], output: "8080", ...over })

test("a question is a card in the reply, not above the box, and its answer stays in the conversation", async () => {
  await open()
  await push(snapshot([message("m1", { role: "user", text: "Start it", agentId: null })]))
  await push({ _tag: "turn-started", turn: turn("running") })
  await push({ _tag: "approval", approval: question })
  const card = (await screen.findByRole("radio", { name: "8080" })).closest<HTMLElement>("section[aria-label]")!
  expect(card.closest("[data-testid=chat-bottom]")).toBeNull()
  fireEvent.click(screen.getByRole("radio", { name: "8080" }))
  fireEvent.click(within(card).getByRole("button", { name: "Send" }))
  await waitFor(() => expect(ctl.rpcs.at(-1)).toEqual(["decide", { approvalId: "q1", outcome: "approved", reason: "8080" }]))
  // The card goes, and the question with its answer takes its place in the reply.
  await push({ _tag: "step-finished", step: askStep() })
  await push({ _tag: "approval-resolved", approvalId: "q1", outcome: "approved", reason: "8080", by: "user" })
  const asked = await screen.findByRole("group", { name: "The agent asked a question" })
  expect(within(asked).getByText("8080")).toBeTruthy()
  expect(screen.queryByRole("radio")).toBeNull()
  // The finished reply keeps it too (the saved step carries the question and the answer).
  await push({ _tag: "turn-completed", turn: turn("completed"), message: message("m2", { text: "On 8080.", turnId: "t1", steps: [{ tool: ASK_TOOL_NAME, args: "{}", status: "ok", result: "8080", title: "Which port?", at: 0 }] }) })
  await waitFor(() => expect(screen.getByText("On 8080.")).toBeTruthy())
  expect(within(screen.getByRole("group", { name: "The agent asked a question" })).getByText("8080")).toBeTruthy()
})

test("a skipped question stays in the reply and says so", async () => {
  await open()
  await push(snapshot([message("m2", { turnId: "t1", steps: [{ tool: ASK_TOOL_NAME, args: "{}", status: "refused", result: "", title: "Which port?", at: 0 }] })]))
  const asked = await screen.findByRole("group", { name: "The agent asked a question" })
  expect(within(asked).getByText("Skipped")).toBeTruthy()
})

test("a question skipped while the reply runs becomes a card that says so, at once", async () => {
  await open()
  await push(snapshot([message("m1", { role: "user", text: "Start it", agentId: null })]))
  await push({ _tag: "turn-started", turn: turn("running") })
  await push({ _tag: "approval", approval: question })
  fireEvent.click(await screen.findByRole("button", { name: "Skip" }))
  await waitFor(() => expect(ctl.rpcs.at(-1)).toEqual(["decide", { approvalId: "q1", outcome: "denied" }]))
  await push({ _tag: "step-finished", step: askStep({ status: "refused", output: "" }) })
  await push({ _tag: "approval-resolved", approvalId: "q1", outcome: "denied", reason: null, by: "user" })
  const asked = await screen.findByRole("group", { name: "The agent asked a question" })
  expect(within(asked).getByText("Which port?")).toBeTruthy()
  expect(within(asked).getByText("Skipped")).toBeTruthy()
  expect(screen.queryByText("Which port?", { selector: ".ap-ask-question" })).toBeNull()
})

test("what you allowed or refused stays where it was asked, live, saved and after a reload, and nothing follows the answer", async () => {
  const ask = (id: string, args: string) => ({ ...question, id, kind: "command", tool: "Bash", summary: `Run ${args}`, args, title: { key: "approval.titles.command" } })
  const run = (id: string, detail: string, status: string) => ({ ...askStep(), id, kind: "run", tool: "run", title: `Run ${detail}`, detail, status, output: "" })
  const row = (command: string) => screen.getAllByRole("group", { name: "Your answers" }).flatMap((card) => within(card).queryAllByText(command)).at(-1)!.closest("li")!
  await open()
  await push(snapshot([message("m1", { role: "user", text: "Start it", agentId: null })]))
  await push({ _tag: "turn-started", turn: turn("running") })
  await push({ _tag: "step-started", step: run("s1", "git status", "running") })
  await push({ _tag: "approval", approval: ask("p1", "git status") })
  // The card is in the reply, never above the box, and the step it stops isn't repeated beside it.
  const card = await screen.findByRole("region", { name: "Ana asks for your approval" })
  expect(card.closest("[data-testid=chat-bottom]")).toBeNull()
  expect(within(card).getByText("git status")).toBeTruthy()
  expect(screen.queryByText("Run git status")).toBeNull()
  fireEvent.click(within(card).getByRole("button", { name: "Approve" }))
  await waitFor(() => expect(ctl.rpcs.at(-1)).toEqual(["decide", { approvalId: "p1", outcome: "approved" }]))
  await push({ _tag: "approval-resolved", approvalId: "p1", outcome: "approved", reason: null, by: "user" })
  expect(screen.queryByRole("region", { name: "Ana asks for your approval" })).toBeNull()
  await push({ _tag: "step-finished", step: run("s1", "git status", "ok") })
  await push({ _tag: "step-started", step: run("s2", "rm x", "running") })
  await push({ _tag: "approval", approval: ask("p2", "rm x") })
  await push({ _tag: "approval-resolved", approvalId: "p2", outcome: "denied", reason: null, by: "user" })
  await push({ _tag: "step-finished", step: run("s2", "rm x", "error") })
  await push({ _tag: "approval", approval: ask("p3", "a command no step has") })
  await push({ _tag: "approval-resolved", approvalId: "p3", outcome: "approved", reason: null, by: "user" })
  expect(within(row("git status")).getByText("Allowed")).toBeTruthy()
  expect(within(row("rm x")).getByText("Denied")).toBeTruthy()
  const saved = (detail: string, status: string) => ({ tool: "run", args: detail, status, result: "", title: `Run ${detail}`, detail, at: 0 })
  await push({ _tag: "turn-completed", turn: turn("completed"), message: message("m2", { text: "All done.", turnId: "t1", steps: [saved("git status", "ok"), saved("rm x", "error")] }) })
  const saveds = [message("m2", { text: "All done.", turnId: "t1", steps: [saved("git status", "ok"), saved("rm x", "error")] })]
  const answer = await screen.findByText("All done.")
  expect(within(row("git status")).getByText("Allowed")).toBeTruthy()
  expect(within(row("rm x")).getByText("Denied")).toBeTruthy()
  // The one without a step keeps its line, after the steps and before the answer.
  const line = screen.getByText("a command no step has")
  expect(row("rm x").compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(line.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.getAllByText("Allowed")).toHaveLength(2)
  // A reload brings the answers with the chat.
  cleanup()
  await open()
  await push(snapshot(saveds, { decided: [{ approval: ask("p1", "git status"), outcome: "always", reason: null, at: 5, personId: null }, { approval: ask("p2", "rm x"), outcome: "expired", reason: null, at: 6, personId: null }] }))
  expect(await screen.findByText("Always allowed")).toBeTruthy()
  expect(within(row("rm x")).getByText("No answer in time")).toBeTruthy()
})

test("a long command cut short starts at what it does", () => {
  expect(pastFolder("cd /work/shop && git push\necho ok")).toBe("git push\necho ok")
  expect(pastFolder("cd /work/shop\ngit push")).toBe("git push")
  expect(pastFolder("cd /work/shop")).toBe("cd /work/shop")
})

test("an answered question keeps its options with the one chosen, and a typed answer is shown as such", async () => {
  const step = (result: string) => ({ tool: ASK_TOOL_NAME, args: JSON.stringify({ options: ["8080", "3000"] }), status: "ok", result, title: "Which port?", at: 0 })
  await open()
  await push(snapshot([message("m1", { text: "Done.", turnId: "t1", steps: [step("3000")] }), message("m2", { text: "Again.", turnId: "t2", steps: [step("5000")] })]))
  const [picked, typed] = await screen.findAllByRole("group", { name: "The agent asked a question" })
  fireEvent.click(within(picked!).getByRole("button", { name: /Which port/ }))
  fireEvent.click(within(typed!).getByRole("button", { name: /Which port/ }))
  expect(within(picked!).getAllByRole("listitem").map((o) => [o.textContent, o.getAttribute("aria-current")])).toEqual([["8080", null], ["3000", "true"]])
  expect(within(picked!).queryByText("Your answer")).toBeNull()
  expect(within(typed!).getAllByRole("listitem").every((o) => !o.hasAttribute("aria-current"))).toBe(true)
  expect(within(typed!).getByText("Your answer").parentElement!.textContent).toContain("5000")
})

test("what a task asks shows under the row that handed it, and is answered there", async () => {
  ctl.answers["/api/chats"] = [chat, taskChat]
  ctl.answers.approvals = [{ ...question, id: "p9", chatId: "t1", agentId: "a2", kind: "command", tool: "Bash", summary: "Run curl", args: "curl x", actionHash: "h9" }]
  render(<MemoryRouter><ShellProvider><ChatScreen chatId="c1" /></ShellProvider></MemoryRouter>)
  await screen.findByRole("heading", { name: "Checkout" })
  await push(snapshot([message("m1", { at: 1000 })], { status: { ...status, waits: [{ agentId: "a1", on: ["a2"], taskChatId: "t1" }] } }))
  const card = await screen.findByRole("region", { name: "Rex asks for your approval" })
  expect(within(card).getByText("curl x")).toBeTruthy()
  expect(screen.queryByText(/waits for Rex/)).toBeNull() // the request says it: no second line above the box
  fireEvent.click(within(card).getByRole("button", { name: "Deny" }))
  await waitFor(() => expect(ctl.rpcs.at(-1)).toEqual(["decide", { approvalId: "p9", outcome: "denied", actionHash: "h9" }]))
})

test("a long answer shows a few lines with Show all, live and saved alike", async () => {
  const long = `${"a long answer ".repeat(60)}end`
  await open()
  await push(snapshot([message("m1", { role: "user", text: "Start it", agentId: null })]))
  await push({ _tag: "turn-started", turn: turn("running") })
  await push({ _tag: "step-finished", step: askStep({ output: long }) })
  const asked = await screen.findByRole("group", { name: "The agent asked a question" })
  fireEvent.click(within(asked).getByRole("button", { name: /Which port/ }))
  const clamped = () => asked.querySelector("[data-clamped]")
  expect(clamped()?.textContent).toBe(long)
  fireEvent.click(within(asked).getByRole("button", { name: "Show all" }))
  expect(clamped()).toBeNull()
  fireEvent.click(within(asked).getByRole("button", { name: "Show less" }))
  expect(clamped()).not.toBeNull()
  // The saved reply carries the same text, so nothing grows when the turn ends.
  await push({ _tag: "turn-completed", turn: turn("completed"), message: message("m2", { text: "Done.", turnId: "t1", steps: [{ tool: ASK_TOOL_NAME, args: "{}", status: "ok", result: long, title: "Which port?", at: 0 }] }) })
  await waitFor(() => expect(screen.getByText("Done.")).toBeTruthy())
  const saved = screen.getByRole("group", { name: "The agent asked a question" })
  fireEvent.click(within(saved).getByRole("button", { name: /Which port/ }))
  expect(saved.querySelector("[data-clamped]")?.textContent).toBe(long)
})

test("Enter pressed twice sends one answer", async () => {
  await open()
  await push(snapshot([message("m1", { role: "user", text: "Start it", agentId: null })]))
  await push({ _tag: "turn-started", turn: turn("running") })
  await push({ _tag: "approval", approval: question })
  const box = await screen.findByRole("textbox", { name: "Your answer" })
  fireEvent.change(box, { target: { value: "9090" } })
  fireEvent.keyDown(box, { key: "Enter" })
  fireEvent.keyDown(box, { key: "Enter" })
  await waitFor(() => expect(ctl.rpcs.filter(([tag]) => tag === "decide")).toHaveLength(1))
  await new Promise((r) => setTimeout(r, 60))
  expect(ctl.rpcs.filter(([tag]) => tag === "decide")).toHaveLength(1)
})

test("a question whose reply is not in the chat yet closes the conversation with its card, and what you typed survives a new render", async () => {
  await open()
  await push(snapshot([message("m1")], { approvals: [question] }))
  const box = await screen.findByRole("textbox", { name: "Your answer" })
  expect(box.closest("[role=log]")).not.toBeNull()
  fireEvent.change(box, { target: { value: "half an answ" } })
  await push({ _tag: "text", turnId: "t9", delta: "x" })
  expect((screen.getByRole("textbox", { name: "Your answer" }) as HTMLInputElement).value).toBe("half an answ")
})

test("Stop interrupts the reply; a failed reply offers Try again, which retries it", async () => {
  await open()
  await push(snapshot([message("m1", { error: "boom" })]))
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }))
  expect(ctl.rpcs.at(-1)).toEqual(["retry", { chatId: "c1", messageId: "m1" }])
  expect(screen.getByText("boom")).toBeTruthy()
  await push({ _tag: "turn-started", turn: turn("running") })
  fireEvent.click((await screen.findAllByRole("button", { name: "Stop" }))[0]!) // the running reply's own Stop
  expect(ctl.rpcs.at(-1)).toEqual(["interrupt", { chatId: "c1" }])
})

test("a reply whose AI is signed out says so, offers to connect it and the chat's own picker, not a retry that fails again", async () => {
  ctl.answers["/api/models"] = [
    { id: "claude-cli/sonnet", provider: "claude-cli", kind: "subscription", available: false, hint: "", name: "Sonnet 5.6" },
    { id: "codex-cli/gpt-6.2-sol", provider: "codex-cli", kind: "subscription", available: true, hint: "", name: "GPT-6.2-Sol" }
  ]
  await open()
  await push(snapshot([message("m1", { error: "Not logged in · Please run /login", model: "claude-cli/sonnet" })]))
  const card = await screen.findByRole("alert")
  expect(within(card).getByText(/^Claude isn't signed in\./)).toBeTruthy()
  expect(within(card).getByRole("button", { name: "Connect" })).toBeTruthy()
  expect(within(card).queryByRole("button", { name: "Try again" })).toBeNull()
  expect(within(card).getByRole("button", { name: "Use another model" })).toBeTruthy()
})

test("a stop card names who waits and Continue sends their handles at once", async () => {
  await open()
  await push(snapshot([message("m1")]))
  await push({ _tag: "handoff", turnId: "t1", from: "a1", to: ["a2"], via: "limit", stop: "stall" })
  expect(await screen.findByText(/Three rounds in a row/)).toBeTruthy()
  expect(screen.getByText("Rex are waiting.".replace("are", "are"))).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Continue" }))
  await waitFor(() => expect(ctl.rpcs.some(([tag, p]) => tag === "send" && (p as { text: string }).text === "@rex go on")).toBe(true))
})

test("what you write while a reply runs waits in the queue and goes once the chat is free", async () => {
  await open()
  await push(snapshot([message("m1")], { turns: [turn("running")] }))
  const box = await screen.findByRole("textbox", { name: "Message" })
  fireEvent.change(box, { target: { value: "then this" } })
  fireEvent.keyDown(box, { key: "Enter" })
  expect(await screen.findByText("then this")).toBeTruthy()
  expect(ctl.rpcs.filter(([tag]) => tag === "send")).toHaveLength(0)
  await push({ _tag: "turn-completed", turn: turn("completed"), message: message("m9", { text: "done", turnId: "t1" }) })
  await waitFor(() => expect(ctl.rpcs.filter(([tag]) => tag === "send")).toHaveLength(1))
})

test("a message that @mentions a teammate of the project's crew adds them to the chat first", async () => {
  // Spec 041: only who is placed here can be called; in a project, its crew.
  ctl.answers["/api/projects"] = [{ id: "p1", name: "Shop", brief: "", path: null, agentIds: ["a1", "a2"], teamIds: [], sharedBrowser: false, createdAt: 0 }]
  ctl.answers["/api/chats"] = [{ ...chat, projectId: "p1", agentIds: ["a1"] }]
  ctl.answers["/api/chats/c1"] = { ...chat, projectId: "p1", agentIds: ["a1", "a2"] }
  await open()
  await push(snapshot())
  const box = await screen.findByRole("textbox", { name: "Message" })
  fireEvent.change(box, { target: { value: "@rex look" } })
  fireEvent.keyDown(box, { key: "Enter" })
  await waitFor(() => expect(ctl.rpcs.some(([tag]) => tag === "send")).toBe(true))
  expect(ctl.requests.find(([method, path]) => method === "PATCH" && path === "/api/chats/c1")?.[2]).toEqual({ agentIds: ["a1", "a2"] })
})

test("in a channel, an @mention of an agent not added there adds nobody (spec 041)", async () => {
  ctl.answers["/api/chats"] = [{ ...chat, agentIds: ["a1"] }]
  await open()
  await push(snapshot())
  const box = await screen.findByRole("textbox", { name: "Message" })
  fireEvent.change(box, { target: { value: "@rex look" } })
  fireEvent.keyDown(box, { key: "Enter" })
  await waitFor(() => expect(ctl.rpcs.some(([tag]) => tag === "send")).toBe(true))
  expect(ctl.requests.some(([method, path]) => method === "PATCH" && path === "/api/chats/c1")).toBe(false)
})

test("find runs on the messages, including the ones the list has not mounted", async () => {
  await open()
  await push(snapshot([message("m1", { text: "alpha one" }), message("m2", { text: "beta two", at: 2000 })]))
  fireEvent.keyDown(document, { key: "f", ctrlKey: true })
  const input = await screen.findByRole("searchbox", { name: "Find in this chat" })
  fireEvent.change(input, { target: { value: "beta" } })
  expect(await screen.findByText("1 of 1")).toBeTruthy()
  fireEvent.change(input, { target: { value: "zzz" } })
  expect(await screen.findByText("No message with this text.")).toBeTruthy()
})

test("a reply's Info names its steps and opens the trace the engine built, with its totals", async () => {
  ctl.answers["/api/turns/turn-m1/trace"] = {
    turnId: "turn-m1", at: 5000, from: 1000, to: 5000, durationMs: 4000, cost: 0.5, inputTokens: 10, outputTokens: 20, cachedTokens: 0, modelCalls: 1, toolCalls: 1, errors: 0,
    turns: [{ id: "turn-m1", agentId: "a1", state: "completed", startedAt: 1000, endedAt: 5000, error: null, askedBy: null, routeNote: null, switches: [], calls: [], steps: [], why: { kind: "you" }, rows: [{ kind: "tool", title: "Read context.ts", startedAt: 1000, endedAt: 2000, slowest: true, call: null, stepId: null, switch: null }] }]
  }
  await open()
  await push(snapshot([message("m1", { steps: [{ tool: "read", args: "context.ts", status: "ok", result: "" }] })]))
  const info = await screen.findByRole("button", { name: "Details" })
  act(() => info.focus())
  const tip = await screen.findByRole("tooltip")
  expect(tip.textContent).toMatch(/1 step[\s\S]*Click to see more/)
  fireEvent.click(info)
  const dialog = await screen.findByRole("dialog")
  expect(await within(dialog).findByText("Read context.ts")).toBeTruthy()
  expect(within(dialog).getByText("You called")).toBeTruthy()
  expect(within(dialog).getByText("Slowest")).toBeTruthy()
  expect(within(dialog).queryByRole("radio")).toBeNull() // one agent alone has no map
})

test("a reply a team made opens its map: who did each part, one part beside it, and the same team over time", async () => {
  const part = { chatId: "c1", parentId: null, title: "", review: false, state: "done", turnIds: [], workedMs: 4000, cost: 0, inputTokens: 1, outputTokens: 1, checks: [], detail: null, result: null, changes: [], artifacts: [], error: null }
  const turn = { state: "completed", startedAt: 1000, endedAt: 5000, error: null, askedBy: null, routeNote: null, switches: [], calls: [], steps: [], why: { kind: "you" }, rows: [] }
  ctl.answers["/api/turns/turn-m1/trace"] = {
    turnId: "turn-m1", at: 5000, from: 1000, to: 5000, durationMs: 4000, cost: 0, inputTokens: 2, outputTokens: 2, cachedTokens: 0, modelCalls: 2, toolCalls: 0, errors: 0,
    turns: [{ ...turn, id: "turn-m1", agentId: "a1" }, { ...turn, id: "t2", agentId: "a2", why: { kind: "asked", agentId: "a1" } }],
    parts: [
      { ...part, id: "lead", agentId: "a1", turnIds: ["turn-m1"], title: "Launch", state: "partial" },
      { ...part, id: "table", agentId: "a2", parentId: "lead", chatId: "t1", turnIds: ["t2"], title: "Price table", result: "Three prices", checks: [{ text: "All three are there", proof: "Read them twice" }] },
      { ...part, id: "check", agentId: "a2", parentId: "lead", chatId: "c1", title: "Look it over", state: "queued", workedMs: 0 }
    ]
  }
  await open()
  await push(snapshot([message("m1")]))
  fireEvent.click(await screen.findByRole("button", { name: "Details" }))
  const dialog = within(await screen.findByRole("dialog"))
  expect(await dialog.findByRole("heading", { name: "Launch" })).toBeTruthy()
  const card = await dialog.findByRole("button", { name: /: Price table\. Done$/ }, { timeout: 15000 }) // the map comes in a file of its own
  expect(dialog.getByRole("button", { name: /: Look it over\. In line$/ })).toBeTruthy()
  expect(dialog.getByText(/^1 of 2/)).toBeTruthy() // who leads isn't counted
  fireEvent.click(card)
  expect(dialog.getByText("Three prices")).toBeTruthy()
  expect(dialog.getByText("Read them twice")).toBeTruthy()
  expect(dialog.getByRole("button", { name: "Open conversation" })).toBeTruthy()
  expect(dialog.queryByRole("button", { name: "Stop" })).toBeNull() // it ended
  expect(dialog.queryByRole("textbox")).toBeNull() // nothing is written to an agent from here
  fireEvent.click(dialog.getByRole("radio", { name: "Time" }))
  expect(await dialog.findByText("You called")).toBeTruthy()
  expect(dialog.queryByRole("button", { name: /: Price table/ })).toBeNull()
})

test("Edit from here goes back to the message through the engine and drops it and what follows", async () => {
  ctl.answers["/api/chats/c1/rewind"] = { text: "first" }
  await open()
  await push(snapshot([message("m1", { role: "user", text: "first", agentId: null, at: 1 }), message("m2", { at: 2 })]))
  fireEvent.click(await screen.findByRole("button", { name: "Edit from here" }))
  const dialog = await screen.findByRole("dialog")
  fireEvent.click(within(dialog).getByRole("button", { name: "Edit from here" }))
  await waitFor(() => expect(ctl.rpcs.length).toBeGreaterThanOrEqual(0))
  // the message and what follows left the timeline; its text is back in the box
  await waitFor(() => expect((screen.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement).value).toBe("first"))
  expect(screen.queryByText("Hello there")).toBeNull()
})

test("a task handed from this chat is a quiet row between the messages, and opens the task over the chat", async () => {
  ctl.answers["/api/chats"] = [chat, taskChat]
  await open()
  await push(snapshot([message("m1", { text: "Before it", at: 1000 }), message("m2", { text: "After it", at: 2000 })]))
  const row = await screen.findByRole("button", { name: "Task: Write the tests" })
  expect(row.textContent).toContain("Write the tests")
  expect(row.textContent).toContain("to Rex")
  // Between the two replies, by when the task was created.
  const order = (a: Node, b: Node) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING
  expect(order(screen.getByText("Before it"), row)).toBeTruthy()
  expect(order(row, screen.getByText("After it"))).toBeTruthy()
  fireEvent.click(row)
  const session = await screen.findByRole("dialog", { name: "Rex: Write the tests" })
  expect(screen.queryByRole("complementary", { name: "Side panel" })).toBeNull() // two conversations are never side by side
  fireEvent.click(within(session).getByRole("button", { name: "Close the task" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  // The side panel open under it stays as it was.
  fireEvent.click(await screen.findByRole("button", { name: "Open the side panel" }))
  expect(await screen.findByRole("tab", { name: "Steps" })).toBeTruthy()
  fireEvent.click(row)
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Close the task" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  expect(screen.getByRole("tab", { name: "Steps" })).toBeTruthy()
})

test("the task's dialog shows its state beside its title", async () => {
  const done = { id: "k1", chatId: "c1", taskChatId: "t1", agentId: "a2", byAgentId: "a1", title: "Write the tests", closed: null, outcome: "done", projectId: null, chatTitle: "Checkout", createdAt: 1500, updatedAt: 1600, closedAt: null }
  ctl.answers["/api/chats"] = [chat, taskChat]
  ctl.answers["/api/tasks?open=1"] = [done]
  await open()
  await push(snapshot([message("m1", { at: 1000 })]))
  fireEvent.click(await screen.findByRole("button", { name: "Task: Write the tests" }))
  const panel = await screen.findByRole("dialog", { name: "Rex: Write the tests" })
  await waitFor(() => expect(panel.querySelector("[role=status]")?.textContent).toBe("Your turn"))
})

test("a task chat says whose task it is, with a way back, in the full view only", async () => {
  ctl.answers["/api/chats"] = [chat, taskChat]
  render(<MemoryRouter><ChatScreen chatId="t1" /></MemoryRouter>)
  expect(await screen.findByText("Task from #Checkout")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Open the chat" })).toBeTruthy()
  cleanup()
  render(<MemoryRouter><ChatScreen chatId="t1" embedded /></MemoryRouter>)
  expect(await screen.findByRole("textbox")).toBeTruthy()
  expect(screen.queryByText("Task from #Checkout")).toBeNull()
  expect(screen.queryByRole("button", { name: "Open the chat" })).toBeNull()
})

test("a step shows only its title; what it ran opens on a press, and what you opened stays open when the turn ends", async () => {
  await open()
  await push(snapshot([message("m1", { role: "user", text: "Look", agentId: null })]))
  await push({ _tag: "turn-started", turn: turn("running") })
  await push({ _tag: "step-finished", step: askStep({ id: "s9", kind: "run", tool: null, title: "List the files", detail: "ls -la apps", output: "web", chatId: undefined }) })
  const line = await screen.findByRole("button", { name: "Working" })
  expect(screen.queryByText("List the files")).toBeNull()
  fireEvent.click(line)
  const live = screen.getByRole("button", { name: "List the files" })
  expect(live.getAttribute("aria-expanded")).toBe("false")
  fireEvent.click(live)
  expect(screen.getByText("ls -la apps")).toBeTruthy()
  expect(screen.getByText("web")).toBeTruthy()
  await push({ _tag: "turn-completed", turn: turn("completed"), message: message("m2", { text: "Seen.", turnId: "t1", durationMs: 120_000, steps: [{ tool: "run", args: "git status", status: "ok", result: "clean", title: "Run a command", detail: "git status", at: 0 }] }) })
  const worked = await screen.findByRole("button", { name: "Worked for 2m" })
  expect(worked.getAttribute("aria-expanded")).toBe("true")
  const saved = screen.getByRole("button", { name: "Run a command" })
  expect(saved.getAttribute("aria-expanded")).toBe("true")
  expect(screen.getByText("clean")).toBeTruthy()
  fireEvent.click(saved)
  expect(saved.getAttribute("aria-expanded")).toBe("false")
})

test("a finished reply keeps its work behind one line: remarks and results in the thread, the answer outside", async () => {
  const step = (over: Record<string, unknown>) => ({ tool: "run", args: "bun test", status: "ok", result: " 5 pass\n 1 fail", title: "Ran the tests", detail: "bun test", at: 0, ...over })
  await open()
  await push(snapshot([message("m2", { text: "Let me look.Done, all good.", turnId: "t1", steps: [step({ at: 0 }), { tool: "edit", args: "src/a.ts", status: "ok", result: "", title: "Edited the sum", at: 12 }], changes: [{ path: "src/a.ts", status: "modified", added: 18, removed: 4 }] })]))
  const line = await screen.findByRole("button", { name: "Worked" })
  expect(line.getAttribute("aria-expanded")).toBe("false")
  expect(screen.getByText("Done, all good.")).toBeTruthy()
  expect(screen.queryByText("Let me look.")).toBeNull()
  fireEvent.click(line)
  expect(screen.getByText("Let me look.")).toBeTruthy()
  expect(screen.getByText("1 failed").closest("button")?.textContent).toContain("Ran the tests")
  expect(screen.getByText("+18 −4")).toBeTruthy()
})

test("a running reply's thread folds by itself when it ends, and only its current step is marked", async () => {
  await open()
  await push(snapshot([message("m1", { role: "user", text: "Look", agentId: null })]))
  await push({ _tag: "turn-started", turn: turn("running") })
  await push({ _tag: "step-started", step: askStep({ id: "s9", kind: "run", tool: null, title: "Reading the contract", detail: "cat contract", output: "", status: "running" }) })
  const line = await screen.findByRole("button", { name: "Reading the contract" })
  expect(line.getAttribute("aria-expanded")).toBe("false")
  await push({ _tag: "turn-completed", turn: turn("completed"), message: message("m2", { text: "Read.", turnId: "t1", steps: [{ tool: "run", args: "cat contract", status: "ok", result: "", title: "Read the contract", at: 0 }] }) })
  expect((await screen.findByRole("button", { name: "Worked" })).getAttribute("aria-expanded")).toBe("false")
  expect(screen.queryByText("Read the contract")).toBeNull()
})

test("Reply quotes a message over the box, calls the agent who wrote it, and the sent bubble shows the quote", async () => {
  await open()
  const before = [message("m1", { role: "user", text: "Start", agentId: null }), message("m2", { text: "Use **one** table", agentId: "a2" }), message("m3", { text: "Done" })]
  await push(snapshot(before))
  const box = () => screen.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement
  fireEvent.click((await screen.findAllByRole("button", { name: "Reply" }))[1]!)
  expect(screen.getByTestId("answering").textContent).toBe("RexUse one table")
  expect(box().placeholder).toContain("Rex")
  fireEvent.keyDown(box(), { key: "Escape" })
  expect(screen.queryByTestId("answering")).toBeNull()
  fireEvent.click(screen.getAllByRole("button", { name: "Reply" })[1]!)
  fireEvent.change(box(), { target: { value: "why?" } })
  fireEvent.keyDown(box(), { key: "Enter" })
  const text = "> **Rex:** Use one table\n\n@rex why?"
  await waitFor(() => expect(JSON.stringify(ctl.rpcs)).toContain(JSON.stringify(text).slice(1, -1)))
  expect(screen.queryByTestId("answering")).toBeNull()
  await push(snapshot([...before, message("m4", { role: "user", text, agentId: null })]))
  expect((await screen.findByTitle("Go to the message")).textContent).toBe("RexUse one table")
})

// ---- one card for each request (spec 062) ----
const part = (id: string, over: Record<string, unknown> = {}) => ({ id, chatId: "c1", taskChatId: `chat-${id}`, agentId: "a2", byAgentId: "a1", requestId: "m1", title: `Part ${id}`, closed: null, outcome: null, projectId: null, chatTitle: "Checkout", createdAt: 1500, updatedAt: 1600, closedAt: null, ...over })
const partChat = (id: string) => ({ ...taskChat, id: `chat-${id}`, title: `Rex: Part ${id}` })
const split = [message("m1", { role: "user", text: "Launch posts", agentId: null }), message("m2", { text: "I split it in two.", at: 2000 })]
const openRequest = async (parts: unknown[], approvals: unknown[] = [], messages = split) => {
  ctl.answers["/api/chats"] = [chat, partChat("A"), partChat("B")]
  ctl.answers["/api/chats/c1/request-tasks"] = parts
  ctl.answers.approvals = approvals
  render(<MemoryRouter><ShellProvider><ChatScreen chatId="c1" /></ShellProvider></MemoryRouter>)
  await screen.findByRole("heading", { name: "Checkout" })
  await push(snapshot(messages))
  return screen.findByRole("region", { name: "Launch posts" })
}
const asks = { ...question, id: "q7", chatId: "chat-A", agentId: "a2" }
const reportOf = (id: string) => message(`r${id}`, { agentId: "a2", at: 3000, text: `Status: done. Result: Two posts, ready. Evidence: read twice.\n\n[Open the task](#/chat/chat-${id})` })

test("a request that became two parts is one card: how far along, a line each, and no hand-off lines or reports", async () => {
  const card = await openRequest([part("A", { outcome: "done" }), part("B")], [], [...split, reportOf("A")])
  expect(within(card).getByRole("progressbar", { name: "Progress" }).getAttribute("aria-valuenow")).toBe("50")
  expect(within(card).getByText("1 of 2 tasks ready")).toBeTruthy()
  expect(within(card).queryAllByRole("listitem")).toHaveLength(0) // folded until it is opened
  fireEvent.click(within(card).getByRole("button", { name: /1 of 2 tasks ready/ }))
  expect(within(card).getAllByRole("listitem").map((x) => x.textContent)).toEqual(["Part ARexReady", "Part BRexIn line"])
  expect(screen.queryByRole("button", { name: "Task: Part A" })).toBeNull()
  expect(screen.queryByText("Two posts, ready")).toBeNull()
})

test("a part that asks has a button in place of its state; the question is answered in a dialog, and closing it answers nothing", async () => {
  const card = await openRequest([part("A"), part("B")], [asks])
  expect(screen.queryByRole("radio")).toBeNull() // nothing opened in the conversation
  fireEvent.click(within(card).getByRole("button", { name: "Answer: Part A" }))
  const sent = ctl.rpcs.filter(([tag]) => tag === "decide").length
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Close" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  expect(ctl.rpcs.filter(([tag]) => tag === "decide")).toHaveLength(sent)
  fireEvent.click(within(card).getByRole("button", { name: "Answer: Part A" }))
  const dialog = await screen.findByRole("dialog")
  expect(within(dialog).getByText("Which port?")).toBeTruthy()
  fireEvent.click(within(dialog).getByRole("radio", { name: "8080" }))
  fireEvent.click(within(dialog).getByRole("button", { name: "Send" }))
  await waitFor(() => expect(ctl.rpcs.findLast(([tag]) => tag === "decide")).toEqual(["decide", { approvalId: "q7", outcome: "approved", reason: "8080" }]))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
})

test("a permission a part asks for is reviewed in the same dialog", async () => {
  const card = await openRequest([part("A"), part("B")], [{ ...asks, kind: "command", tool: "Bash", summary: "Run curl", args: "curl x", actionHash: "h9" }])
  fireEvent.click(within(card).getByRole("button", { name: "Review: Part A" }))
  const dialog = await screen.findByRole("dialog")
  expect(within(dialog).getByText("curl x")).toBeTruthy()
  fireEvent.click(within(dialog).getByRole("button", { name: "Deny" }))
  await waitFor(() => expect(ctl.rpcs.findLast(([tag]) => tag === "decide")).toEqual(["decide", { approvalId: "q7", outcome: "denied", actionHash: "h9" }]))
})

test("a part opens over the chat with what came of it and its subtasks", async () => {
  const sub = part("S", { chatId: "chat-A", taskChatId: null, byAgentId: "a2", title: "Pictures" })
  const card = await openRequest([part("A", { outcome: "done" }), part("B"), sub], [], [...split, reportOf("A")])
  fireEvent.click(within(card).getByRole("button", { name: /1 of 2 tasks ready/ }))
  fireEvent.click(within(card).getByRole("button", { name: /^Part A/ }))
  const panel = await screen.findByRole("dialog", { name: "Part A" })
  expect(within(within(panel).getByRole("region", { name: "Result" })).getByText("Two posts, ready")).toBeTruthy()
  expect(within(panel).getByRole("region", { name: "Subtasks" }).textContent).toContain("Pictures")
})

test("a card that ended folds to its title, and opens to its lines", async () => {
  const card = await openRequest([part("A", { outcome: "done" }), part("B", { outcome: "done" })])
  const head = within(card).getByRole("button", { name: /2 tasks ready in/ })
  expect(within(card).queryByRole("progressbar")).toBeNull()
  expect(head.getAttribute("aria-expanded")).toBe("false")
  fireEvent.click(head)
  expect(head.getAttribute("aria-expanded")).toBe("true")
  expect(within(card).getAllByRole("listitem")).toHaveLength(2)
})

const cardOutOfSight = () => {
  const measured = HTMLElement.prototype.getBoundingClientRect
  Element.prototype.getBoundingClientRect = function (this: Element) { return this.hasAttribute("data-work") ? ({ top: 900, bottom: 1000 } as DOMRect) : measured.call(this as HTMLElement) }
  delete (HTMLElement.prototype as Partial<HTMLElement>).getBoundingClientRect
}

test("while its card is out of sight a request is one line over the box, and its question is answered from there", async () => {
  await openRequest([part("A"), part("B")], [asks])
  cardOutOfSight()
  await push(snapshot([...split, message("m3", { text: "Meanwhile.", at: 2500 })]))
  const bottom = screen.getByTestId("chat-bottom")
  expect(await within(bottom).findByRole("button", { name: /Launch posts\s*· 0%/ })).toBeTruthy()
  fireEvent.click(within(bottom).getByRole("button", { name: "Answer: Part A" }))
  expect(await screen.findByRole("dialog")).toBeTruthy()
})

test("a request the header shows is not repeated over the box while nothing waits for you", async () => {
  await openRequest([part("A"), part("B")])
  cardOutOfSight()
  await push(snapshot([...split, message("m3", { text: "Meanwhile.", at: 2500 })]))
  expect(screen.getByRole("button", { name: /^Launch posts · / })).toBeTruthy()
  expect(within(screen.getByTestId("chat-bottom")).queryByRole("button", { name: /Launch posts/ })).toBeNull()
})

// ---- a command an agent left running (spec 063) ----
const left = (id: string, over: Record<string, unknown> = {}) => ({ id, chatId: "c1", agentId: "a1", command: `bun test ${id}`, why: `Suite ${id}`, state: "running", exitCode: null, until: null, startedAt: Date.now() - 6 * 60_000, endedAt: null, ...over })

test("a command left running is one line under its reply, with the time so far and Stop; an ended one says how", async () => {
  const { until: _, ...older } = left("w1") // from a server before times
  ctl.answers["/api/chats/c1/waits"] = [left("w0", { startedAt: 1000, endedAt: 1000 + 12 * 60_000, state: "ended", exitCode: 1 }), older]
  await open()
  await push(snapshot([message("m1", { role: "user", text: "Run them", agentId: null }), message("m2", { text: "They are running.", at: Date.now() })]))
  const line = await screen.findByRole("button", { name: /^Suite w1/ })
  expect(line.textContent).toBe("Suite w1 running for 6m")
  expect(screen.getByRole("button", { name: /^Suite w0/ }).textContent).toBe("Suite w0 ended with an error in 12m")
  expect(screen.queryByRole("button", { name: "Stop: Suite w0" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Stop: Suite w1" }))
  await waitFor(() => expect(JSON.stringify(ctl.requests)).toContain("/api/chats/c1/waits/w1/stop"))
})

const later = (id: string, over: Record<string, unknown> = {}) => left(id, { command: "", why: `Look ${id}`, until: Date.now(), ...over })
// Built from this computer's own calendar, so it reads the same in any zone, and is never today.
const PAST = new Date(2020, 2, 4, 14, 30).getTime()

test("a time waited for is a line with the hour and Cancel, and opens nothing; after, it says it went on or was cancelled", async () => {
  ctl.answers["/api/chats/c1/waits"] = [
    later("t1"), later("t2", { until: PAST }), later("t3", { state: "ended", endedAt: PAST }), later("t4", { state: "stopped", endedAt: PAST }), later("t5", { state: "ended", endedAt: Date.now() })
  ]
  clearResourceCache() // the lines of the test before are still cached
  await open()
  await push(snapshot([message("m1", { text: "I'll look later.", at: Date.now() })]))
  const line = async (id: string) => (await screen.findByText(`Look ${id}`)).closest("[data-work]")!.textContent
  expect(await line("t1")).toMatch(/^Look t1 at \d\d:\d\d\s[AP]MCancel$/)
  expect(await line("t2")).toMatch(/^Look t2 on Mar 4 at 02:30\sPMCancel$/)
  expect(await line("t3")).toMatch(/^Look t3 went on Mar 4 at 02:30\sPM$/)
  expect(await line("t4")).toBe("Look t4 cancelled")
  expect(await line("t5")).toMatch(/^Look t5 went on at \d\d:\d\d\s[AP]M$/)
  expect(screen.queryByRole("button", { name: /^Look t/ })).toBeNull()
  expect(screen.queryByRole("button", { name: /^Stop: / })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Cancel: Look t1" }))
  await waitFor(() => expect(JSON.stringify(ctl.requests)).toContain("/api/chats/c1/waits/t1/stop"))
})

const printed = (text: string | null, over: Record<string, unknown> = {}) => ({ size: 9, text, cut: false, kept: true, ...over })

test("a press opens what the command prints beside the chat, live, and a second one closes it", async () => {
  ctl.answers["/api/chats/c1/waits"] = [left("w1")]
  ctl.answers["/api/chats/c1/waits/w1/output"] = printed("12 pass")
  ctl.answers["/api/chats/c1/waits/w1/output?after=9"] = printed("12 pass\n13 pass", { size: 17, cut: true })
  ctl.answers["/api/chats/c1/waits/w1/output?after=17"] = printed(null, { size: 17 })
  await open()
  await push(snapshot([message("m1", { role: "user", text: "Run them", agentId: null }), message("m2", { text: "They are running.", at: Date.now() })]))
  const line = await screen.findByRole("button", { name: /^Suite w1/ })
  fireEvent.click(line)
  const panel = await screen.findByRole("complementary", { name: "Output: Suite w1" })
  expect(line.getAttribute("aria-expanded")).toBe("true")
  expect(within(panel).getByText("bun test w1")).toBeTruthy()
  const out = await within(panel).findByRole("region", { name: "What the command printed" })
  expect(out.textContent).toBe("12 pass")
  await waitFor(() => expect(out.textContent).toBe("Only the last part is shown.12 pass\n13 pass"), { timeout: 4000 })
  fireEvent.click(within(panel).getByRole("button", { name: "Stop: Suite w1" }))
  await waitFor(() => expect(JSON.stringify(ctl.requests)).toContain("/api/chats/c1/waits/w1/stop"))
  fireEvent.click(line)
  await waitFor(() => expect(line.getAttribute("aria-expanded")).toBe("false"))
}, 10_000)

test("an ended command says so in words when its output is empty or no longer kept", async () => {
  ctl.answers["/api/chats/c1/waits"] = [left("w1", { state: "ended", exitCode: 0, endedAt: Date.now() }), left("w2", { state: "stopped", endedAt: Date.now() })]
  ctl.answers["/api/chats/c1/waits/w1/output"] = printed("")
  ctl.answers["/api/chats/c1/waits/w2/output"] = printed("", { size: 0, kept: false })
  await open()
  await push(snapshot([message("m1", { text: "Running.", at: Date.now() })]))
  fireEvent.click(await screen.findByRole("button", { name: /^Suite w1/ }))
  expect(await screen.findByText("It printed nothing.")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: /^Suite w2/ }))
  expect(await screen.findByText("Its output is no longer kept: it stays for 7 days.")).toBeTruthy()
})

test("out of sight, the last command left running is the line over the box, and the way to what it prints", async () => {
  ctl.answers["/api/chats/c1/waits"] = [left("w1"), left("w2"), later("t1")] // the time is neither shown nor counted
  await open()
  cardOutOfSight()
  await push(snapshot([message("m1", { text: "Running.", at: Date.now() })]))
  const line = await within(screen.getByTestId("chat-bottom")).findByRole("button", { name: /Suite w2/ })
  expect(line.textContent).toBe("Suite w2· 6m · 1 more")
  fireEvent.click(line)
  expect(await screen.findByRole("complementary", { name: "Output: Suite w2" })).toBeTruthy()
})

test("a part whose agent waits for a time says until when, with no time counter", async () => {
  ctl.answers["/api/waits"] = [later("t1", { chatId: "chat-A", agentId: "a2", until: PAST })]
  const card = await openRequest([part("A"), part("B")])
  fireEvent.click(within(card).getByRole("button", { name: /0 of 2 tasks ready/ }))
  await waitFor(() => expect(within(card).getAllByRole("listitem")[0]!.textContent).toMatch(/^Part ARex·Waits until Mar 4 at 02:30\sPMWaiting$/))
  expect(card.textContent).not.toContain("working")
})

test("a part whose agent left a command running says what it waits for; in its drawer the output has a way back", async () => {
  const suite = left("w1", { chatId: "chat-A", agentId: "a2", why: "Test suite" })
  ctl.answers["/api/waits"] = [suite]
  ctl.answers["/api/chats/chat-A/waits"] = [suite]
  ctl.answers["/api/chats/chat-A/waits/w1/output"] = printed("12 pass")
  const card = await openRequest([part("A"), part("B")])
  fireEvent.click(within(card).getByRole("button", { name: /0 of 2 tasks ready/ }))
  await waitFor(() => expect(within(card).getAllByRole("listitem").map((x) => x.textContent)).toEqual(["Part ARex·Waits for: test suite,\u00a06mWaiting", "Part BRexIn line"]))
  expect(within(card).getByText("Rex is working")).toBeTruthy()
  fireEvent.click(within(card).getByRole("button", { name: /^Part A/ }))
  const task = await screen.findByRole("dialog", { name: "Part A" })
  fireEvent.click(await within(task).findByRole("button", { name: /^Test suite/ }))
  const panel = await screen.findByRole("complementary", { name: "Output: Test suite" })
  expect(await within(panel).findByText("12 pass")).toBeTruthy()
  fireEvent.click(within(panel).getByRole("button", { name: "Back to the task" }))
  expect(within(screen.getByRole("dialog", { name: "Part A" })).queryByRole("complementary", { name: "Output: Test suite" })).toBeNull()
})

test("on a phone search is in the header, “…” reaches people and panels, and the model is in the box", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width: 760px"), addEventListener() {}, removeEventListener() {} }))
  try {
    await open()
    expect(screen.getByText("Ana and Rex")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy()
    const choose = async (menu: string, row: RegExp) => {
      fireEvent.click(screen.getByRole("button", { name: menu }))
      await act(async () => {
        fireEvent.click(await screen.findByRole("menuitem", { name: row }))
        await new Promise((r) => setTimeout(r, 20))
      })
    }
    fireEvent.click(screen.getByRole("button", { name: "Find in this chat" }))
    expect(screen.getByRole("searchbox")).toBeTruthy()
    await choose("More for this conversation", /^Panels/)
    expect(await screen.findByRole("complementary", { name: "Side panel" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /^Choose model/ }))
    expect(await screen.findByRole("dialog", { name: "Choose model" })).toBeTruthy()
  } finally {
    vi.unstubAllGlobals()
  }
})
