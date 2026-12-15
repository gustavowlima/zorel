import { expect, test } from "bun:test"
import { emptyChat, reduceChat, workingAgents } from "./chat-state.ts"
import type { ChatEvent, ChatStatus, Turn, WorkStep } from "./events.ts"
import type { Message } from "./index.ts"

const now = () => 1000
const status = (state: ChatStatus["state"]): ChatStatus => ({ chatId: "c1", state, agentId: "a1", label: "", unread: false, updatedAt: 0 })
const turn = (id: string, state: Turn["state"] = "running"): Turn => ({ id, chatId: "c1", agentId: "a1", model: "m", accountId: null, clientId: null, state, startedAt: 5, endedAt: null, firstTokenAt: null, error: null, usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0 } })
const message = (id: string, role: Message["role"], text: string): Message => ({ id, chatId: "c1", role, agentId: role === "assistant" ? "a1" : null, text, model: null, error: null, steps: [], attachments: [], switches: [], turnId: null, roundOf: null, changes: [], revertedAt: null, accountId: null, cost: null, inputTokens: 0, outputTokens: 0, durationMs: null, at: 1 })
const step = (id: string, turnId: string, status: WorkStep["status"] = "running"): WorkStep => ({ id, turnId, kind: "read", title: "Read a.ts", detail: "a.ts", tool: null, files: [], status, startedAt: 0, durationMs: null, changes: [], output: "" })
const fold = (events: ReadonlyArray<ChatEvent>) => events.reduce((s, e) => reduceChat(s, e, now), emptyChat)
const snapshot = (over: Partial<Extract<ChatEvent, { _tag: "snapshot" }>["snapshot"]> = {}): ChatEvent => ({
  _tag: "snapshot",
  snapshot: { messages: [], turns: [], partial: [], steps: [], approvals: [], status: status("idle"), ...over }
})

test("the snapshot replaces the state: a running turn comes back with its text so far and its steps", () => {
  const s = fold([
    snapshot({ messages: [message("m1", "user", "hi")], turns: [turn("t1"), turn("t2", "queued")], partial: [{ turnId: "t1", text: "Hel" }], steps: [step("s1", "t1")], status: status("running") }),
    { _tag: "message", message: message("m2", "user", "again") },
    snapshot({ messages: [message("m1", "user", "hi")], turns: [turn("t1")], partial: [{ turnId: "t1", text: "Hello" }] })
  ])
  expect(s.ready).toBe(true)
  expect(s.messages.map((m) => m.id)).toEqual(["m1"])
  expect(s.pending).toBe(1)
  expect(s.lives).toEqual([{ turnId: "t1", agentId: "a1", model: "m", text: "Hello", steps: [], stepAt: {}, startedAt: 5, thinking: { text: "", now: false, since: 0, took: 0 } }])
})

test("a live reply: text deltas, steps placed where the text stood, then the saved message takes its place", () => {
  const s1 = fold([snapshot(), { _tag: "queued", turn: turn("t1", "queued") }, { _tag: "turn-started", turn: turn("t1") }, { _tag: "text", turnId: "t1", delta: "Let me look." }, { _tag: "step-started", step: step("s1", "t1") }, { _tag: "step-finished", step: step("s1", "t1", "ok") }, { _tag: "text", turnId: "t1", delta: " Done." }])
  expect(s1.pending).toBe(1)
  expect(s1.lives[0]!.text).toBe("Let me look. Done.")
  expect(s1.lives[0]!.steps.map((x) => x.status)).toEqual(["ok"])
  expect(s1.lives[0]!.stepAt).toEqual({ s1: 12 })
  const done = message("m9", "assistant", "Let me look. Done.")
  const s2 = [{ _tag: "turn-completed", turn: turn("t1", "completed"), message: done } as const, { _tag: "message", message: done } as const].reduce((s, e) => reduceChat(s, e, now), s1)
  expect(s2.lives).toEqual([])
  expect(s2.pending).toBe(0)
  expect(s2.messages.map((m) => m.id)).toEqual(["m9"])
})

test("reasoning is thinking until the reply's text or a step comes; the time it took is kept", () => {
  let clock = 1000
  const at = () => clock
  const started = reduceChat(reduceChat(emptyChat, snapshot(), at), { _tag: "turn-started", turn: turn("t1") }, at)
  const s1 = reduceChat(started, { _tag: "reasoning", turnId: "t1", delta: "Checking " }, at)
  clock = 1400
  const s2 = reduceChat(s1, { _tag: "reasoning", turnId: "t1", delta: "the file" }, at)
  expect(s2.lives[0]!.thinking).toEqual({ text: "Checking the file", now: true, since: 1000, took: 0 })
  clock = 2600
  const s3 = reduceChat(s2, { _tag: "text", turnId: "t1", delta: "Done." }, at)
  expect(s3.lives[0]!.thinking).toEqual({ text: "Checking the file", now: false, since: 1000, took: 1600 })
  expect(s3.lives[0]!.text).toBe("Done.")
  clock = 3000
  const s4 = reduceChat(s3, { _tag: "reasoning", turnId: "t1", delta: " again" }, at)
  clock = 3500
  const s5 = reduceChat(s4, { _tag: "step-started", step: step("s1", "t1") }, at)
  expect(s5.lives[0]!.thinking).toEqual({ text: "Checking the file again", now: false, since: 3000, took: 2100 })
  // The saved reply takes the live one's place, and its thinking goes with it.
  expect(reduceChat(s5, { _tag: "turn-completed", turn: turn("t1", "completed"), message: message("m9", "assistant", "Done.") }, at).lives).toEqual([])
})

test("stopped and failed replies keep what was written; a failover drops it; idle clears the queue", () => {
  const started = fold([snapshot(), { _tag: "turn-started", turn: turn("t1") }, { _tag: "text", turnId: "t1", delta: "partial" }])
  const moved = reduceChat(started, { _tag: "failover", turnId: "t1", switch: { fromModel: "m", fromAccountId: null, toModel: "n", toAccountId: null, reason: "rate_limit", until: null } }, now)
  expect(moved.lives[0]!.text).toBe("")
  expect(moved.lives[0]!.model).toBe("n")
  const stopped = reduceChat(moved, { _tag: "interrupted", turn: turn("t1", "interrupted"), message: message("m3", "assistant", "partial") }, now)
  expect(stopped.messages.map((m) => m.text)).toEqual(["partial"])
  expect(stopped.notes).toEqual([])
  const busy = fold([snapshot({ turns: [turn("t1", "queued"), turn("t2", "queued")] })])
  expect(reduceChat(busy, { _tag: "status", status: status("idle") }, now).pending).toBe(0)
})

test("continuing and resumed: one quiet note per event, tied to a running turn, none for an unknown turn", () => {
  const started = fold([snapshot(), { _tag: "turn-started", turn: turn("t1") }])
  const once = reduceChat(reduceChat(started, { _tag: "continuing", turnId: "t1" }, now), { _tag: "resumed", turnId: "t1" }, now)
  expect(once.notes.map((n) => [n.kind, "turnId" in n && n.turnId])).toEqual([["continuing", "t1"], ["resumed", "t1"]])
  expect(reduceChat(started, { _tag: "continuing", turnId: "nope" }, now).notes).toEqual([])
  expect(reduceChat(started, { _tag: "resumed", turnId: "nope" }, now).notes).toEqual([])
})

// A copy (spec 016) is hidden while its agent's turn runs: the status says who is at work.
test("workingAgents: the agents at work now, from the status", () => {
  const at = (over: Partial<ChatStatus>): ChatStatus => ({ ...status("running"), ...over })
  expect(workingAgents(null)).toEqual([])
  expect(workingAgents(at({ state: "idle", agentId: null }))).toEqual([])
  expect(workingAgents(at({ state: "failed" }))).toEqual([])
  expect(workingAgents(at({ state: "running", agentId: null }))).toEqual([])
  expect(workingAgents(at({ state: "running", agentId: "a1" }))).toEqual(["a1"])
  expect(workingAgents(at({ state: "waiting", agentId: "a1" }))).toEqual(["a1"])
  expect(workingAgents(at({ state: "running", agentId: "a1", agentIds: ["a1", "a2"] }))).toEqual(["a1", "a2"])
})
