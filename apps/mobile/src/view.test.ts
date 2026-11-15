import { describe, expect, test } from "bun:test"
import { type Agent, type Chat, DEFAULT_PERMISSIONS, type Message } from "@zorel/contracts"
import type { ChatStatus, WorkStep } from "@zorel/contracts/events"
import { addressed, endingOf, liveLine, membersOf, mergeMessages, newChatChoices, orderRecent, previewOf, rowState, savedLine, unechoed, waitingCount } from "./view.ts"

const agent = (id: string, name: string, over: Partial<Agent> = {}): Agent => ({
  id,
  projectId: null,
  name,
  title: "",
  description: "",
  instructions: "",
  model: "anthropic/claude",
  accountId: null,
  effort: null,
  failover: [],
  access: "workspace" as Agent["access"],
  permissions: DEFAULT_PERMISSIONS,
  archivedAt: null,
  monthlyTokens: null,
  replyTokens: null,
  memory: "ask",
  knowledge: "read",
  createdAt: 0,
  ...over
})
const chat = (id: string, lastAt: number | null, over: Partial<Chat> = {}): Chat => ({
  id,
  projectId: null,
  agentIds: ["a1"],
  title: id,
  parentId: null,
  accountId: null,
  effort: null,
  access: null,
  model: "m",
  summary: "",
  summaryUntil: 0,
  learnedUntil: 0,
  failover: null,
  position: null,
  worktree: null,
  agentWorktrees: {},
  resumeAt: null,
  preview: null,
  lastAt,
  createdAt: 0,
  ...over
})
const status = (chatId: string, state: ChatStatus["state"]): ChatStatus => ({ chatId, state, agentId: "a2", label: "", unread: false, updatedAt: 0 })
const message = (id: string, role: Message["role"], text: string, over: Partial<Message> = {}): Message => ({
  id,
  chatId: "c1",
  role,
  agentId: null,
  text,
  model: null,
  error: null,
  steps: [],
  attachments: [],
  switches: [],
  turnId: null,
  changes: [],
  revertedAt: null,
  accountId: null,
  cost: null,
  inputTokens: 0,
  outputTokens: 0,
  durationMs: null,
  at: 0,
  ...over
})
const ana = agent("a1", "Ana")
const leo = agent("a2", "Léo Lima", { title: "Designer" })

describe("Recentes", () => {
  test("waiting on you first, then at work, then newest; a teammate's task stays in its chat", () => {
    const chats = [chat("old", 1), chat("new", 9), chat("busy", 2), chat("needs", 0), chat("never", null), chat("task", 99, { parentId: "new" })]
    const order = orderRecent(chats, { busy: status("busy", "running"), needs: status("needs", "waiting"), old: status("old", "idle") }).map((c) => c.id)
    expect(order).toEqual(["needs", "busy", "new", "old", "never"])
  })
  test("the state line only when there is news; the menu counts who waits", () => {
    expect(rowState(undefined)).toBeUndefined()
    expect(rowState(status("c", "idle"))).toBeUndefined()
    expect(rowState(status("c", "failed"))).toBe("failed")
    expect(waitingCount({ a: status("a", "waiting"), b: status("b", "running"), c: status("c", "waiting") })).toBe(2)
  })
  test("the preview names the agent who wrote it; the person's words go plain", () => {
    expect(previewOf(chat("c", 1, { preview: "Pronto", previewAgentId: "a2" }), [ana, leo])).toEqual({ by: "Léo Lima", text: "Pronto" })
    expect(previewOf(chat("c", 1, { preview: "Oi", previewAgentId: null }), [ana, leo])).toEqual({ by: undefined, text: "Oi" })
    expect(previewOf(chat("c", 1, { preview: "Oi" }), [ana, leo])).toEqual({ by: undefined, text: "Oi" })
    expect(previewOf(chat("c", 1), [ana])).toBeUndefined()
  })
})

describe("who answers", () => {
  test("the chat's teammates in its order; archived and Zorel's own agents left out", () => {
    const gone = agent("a3", "Rex", { archivedAt: 5 })
    const builder = agent("a4", "Builder", { builtin: "builder" })
    expect(membersOf({ agentIds: ["a2", "a3", "a1", "a4", "zz"] }, [ana, leo, gone, builder]).map((a) => a.id)).toEqual(["a2", "a1"])
  })
  test("a new chat offers the agent used last first", () => {
    const local = agent("a5", "Proj", { projectId: "p1" })
    expect(newChatChoices([chat("x", 1, { agentIds: ["a1"] }), chat("y", 5, { agentIds: ["a2"] })], [ana, leo, local]).map((a) => a.id)).toEqual(["a2", "a1"])
    expect(newChatChoices([], [ana, leo]).map((a) => a.id)).toEqual(["a1", "a2"])
  })
  test("someone other than the lead is named first, once", () => {
    expect(addressed("  faz o logo ", leo, ana)).toBe("@leo-lima faz o logo")
    expect(addressed("@leo-lima faz o logo", leo, ana)).toBe("@leo-lima faz o logo")
    expect(addressed("faz o logo", ana, ana)).toBe("faz o logo")
    expect(addressed("faz o logo", undefined, ana)).toBe("faz o logo")
  })
})

describe("the conversation", () => {
  test("a sent message hides once the chat echoes it; a failed one stays", () => {
    const outbox = [
      { clientId: "k1", text: "oi", at: 1, state: "sent" as const, seen: ["m1"] },
      { clientId: "k2", text: "de novo", at: 2, state: "failed" as const, seen: ["m1"] },
      { clientId: "k3", text: "oi", at: 3, state: "sending" as const, seen: ["m1"] }
    ]
    expect(unechoed(outbox, [message("m1", "user", "oi")]).map((o) => o.clientId)).toEqual(["k1", "k2", "k3"])
    expect(unechoed(outbox, [message("m1", "user", "oi"), message("m2", "user", "oi")]).map((o) => o.clientId)).toEqual(["k2", "k3"])
  })
  test("history and the live snapshot merge by id, oldest first", () => {
    const merged = mergeMessages([message("m1", "user", "a", { at: 1 }), message("m2", "assistant", "b", { at: 2 })], [message("m2", "assistant", "b2", { at: 2 }), message("m3", "user", "c", { at: 3 })])
    expect(merged.map((m) => `${m.id}:${m.text}`)).toEqual(["m1:a", "m2:b2", "m3:c"])
  })
  test("how a reply ended", () => {
    expect(endingOf(message("m", "assistant", "x", { error: "interrupted" }))).toBe("interrupted")
    expect(endingOf(message("m", "assistant", "x", { error: "interrompido pelo usuário" }))).toBe("interrupted")
    expect(endingOf(message("m", "assistant", "x", { error: "cancelled" }))).toBe("cancelled")
    expect(endingOf(message("m", "assistant", "x", { error: "rate limited" }))).toBe("failed")
    expect(endingOf(message("m", "assistant", "x"))).toBeUndefined()
    expect(endingOf(message("m", "user", "x", { error: "interrupted" }))).toBeUndefined()
  })
  test("the folded line: the step under way while live, the web's summary when done", () => {
    const step = (id: string, title: string, s: WorkStep["status"]): WorkStep => ({ id, turnId: "t", kind: "read", title, detail: "", tool: null, files: [], status: s, startedAt: 0, durationMs: null, changes: [], output: "" })
    expect(liveLine([])).toBeUndefined()
    expect(liveLine([step("1", "Ler a.ts", "ok"), step("2", "Ler a coleção no site", "running")])).toEqual({ kind: "working", title: "Ler a coleção no site", count: 2 })
    const saved = message("m", "assistant", "x", {
      steps: [
        { tool: "thought", args: "", status: "ok", result: "" },
        { tool: "read", args: "a.ts", status: "ok", result: "" },
        { tool: "run", args: "bun test", status: "error", result: "" },
        { tool: "edit", args: "a.ts, b.ts", status: "ok", result: "" }
      ]
    })
    expect(savedLine(saved)).toEqual({ kind: "done", parts: [{ kind: "read", count: 1 }, { kind: "edit", count: 2 }, { kind: "run", count: 1 }], failed: 1, count: 3 })
    expect(savedLine(message("m", "assistant", "x"))).toBeUndefined()
  })
})
