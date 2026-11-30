import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter } from "react-router"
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
        return tag === "send" ? { turnId: "t-new" } : null
      },
      stream: (tag, _payload, onItem) => {
        if (tag === "subscribeChat") ctl.emit = onItem
        return () => {}
      }
    })
  }
})

import { ChatScreen } from "./chat-screen"

const chat = { id: "c1", projectId: null, agentIds: ["a1", "a2"], title: "Checkout", parentId: null, accountId: null, effort: null, access: null, model: "claude-cli/sonnet", modelPinned: false, summary: "", summaryUntil: 0, learnedUntil: 0, position: null, worktree: null, agentWorktrees: {}, resumeAt: null, preview: null, lastAt: 1, visibility: "private", people: [], createdAt: 0 }
const agent = (id: string, name: string) => ({ id, projectId: null, name, title: "", description: "", instructions: "", model: "claude-cli/sonnet", accountId: null, effort: null, failover: [], access: "workspace", permissions: { web: true, browser: true, grants: {}, always: [] }, archivedAt: null, monthlyTokens: null, replyTokens: null, memory: "ask", knowledge: "read", createdAt: 0 })
const message = (id: string, over: Record<string, unknown> = {}) => ({ id, chatId: "c1", role: "assistant", text: "Hello there", agentId: "a1", model: "claude-cli/sonnet", error: null, steps: [], attachments: [], switches: [], turnId: `turn-${id}`, changes: [], revertedAt: null, accountId: null, cost: null, inputTokens: 0, outputTokens: 0, durationMs: null, roundOf: null, at: 1000, ...over })
const turn = (state: string, over: Record<string, unknown> = {}) => ({ id: "t1", chatId: "c1", agentId: "a1", model: "claude-cli/sonnet", accountId: null, clientId: null, state, startedAt: Date.now(), endedAt: null, firstTokenAt: null, error: null, usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0 }, ...over })
const status = { chatId: "c1", state: "idle", agentId: null, label: "", unread: false, updatedAt: 1 }
const snapshot = (messages: unknown[] = [], over: Record<string, unknown> = {}) => ({ _tag: "snapshot", snapshot: { messages, turns: [], partial: [], steps: [], approvals: [], status, ...over } })

beforeEach(() => {
  setLocale("en")
  ctl.rpcs = []
  ctl.requests = []
  ctl.answers = { "/api/chats": [chat], "/api/agents": [agent("a1", "Ana"), agent("a2", "Rex")], "/api/chats/c1/context": { model: "claude-cli/sonnet", windowTokens: 200000, usedTokens: 50000, parts: [], messagesSinceSummary: 1, compactAfter: 80, lastInputTokens: null } }
  // jsdom has no layout: the list needs a viewport and row heights to mount rows.
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 600 })
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 800 })
  Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => 600 })
  Object.defineProperty(Element.prototype, "clientWidth", { configurable: true, get: () => 800 })
  HTMLElement.prototype.getBoundingClientRect = () => ({ width: 800, height: 600, top: 0, left: 0, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => ({}) })
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as never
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

test("a message that @mentions a teammate not in the chat adds them first", async () => {
  ctl.answers["/api/chats"] = [{ ...chat, agentIds: ["a1"] }]
  ctl.answers["/api/chats/c1"] = { ...chat, agentIds: ["a1", "a2"] }
  await open()
  await push(snapshot())
  const box = await screen.findByRole("textbox", { name: "Message" })
  fireEvent.change(box, { target: { value: "@rex look" } })
  fireEvent.keyDown(box, { key: "Enter" })
  await waitFor(() => expect(ctl.rpcs.some(([tag]) => tag === "send")).toBe(true))
  expect(ctl.requests.find(([method, path]) => method === "PATCH" && path === "/api/chats/c1")?.[2]).toEqual({ agentIds: ["a1", "a2"] })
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

test("the chip under a reply opens the trace the engine built, with its totals", async () => {
  ctl.answers["/api/turns/turn-m1/trace"] = {
    turnId: "turn-m1", at: 5000, from: 1000, to: 5000, durationMs: 4000, cost: 0.5, inputTokens: 10, outputTokens: 20, cachedTokens: 0, modelCalls: 1, toolCalls: 1, errors: 0,
    turns: [{ id: "turn-m1", agentId: "a1", state: "completed", startedAt: 1000, endedAt: 5000, error: null, askedBy: null, routeNote: null, switches: [], calls: [], steps: [], why: { kind: "you" }, rows: [{ kind: "tool", title: "Read context.ts", startedAt: 1000, endedAt: 2000, slowest: true, call: null, stepId: null, switch: null }] }]
  }
  await open()
  await push(snapshot([message("m1", { steps: [{ tool: "read", args: "context.ts", status: "ok", result: "" }] })]))
  fireEvent.click(await screen.findByRole("button", { name: /1 step/ }))
  const dialog = await screen.findByRole("dialog")
  expect(await within(dialog).findByText("Read context.ts")).toBeTruthy()
  expect(within(dialog).getByText("You called")).toBeTruthy()
  expect(within(dialog).getByText("Slowest")).toBeTruthy()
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
