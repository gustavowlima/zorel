import { describe, expect, it } from "vitest"
import { ASK_TOOL_NAME, report } from "@zorel/client"
import type { Message, Step, WorkStep } from "../types"
import { t } from "@zorel/i18n"
import { chip, noteText, continueText, continues, endingOf, askedOf, cutAtAnswers, findMessages, isAskTool, isPass, lastWords, revealStep, round, turnMarks, wantedRows, waitsOnCard, handoffsOf, commandOf } from "./rules"
import { ending } from "@zorel/ui/reply-ending"
import { handleOf, mentions, toJoin, modelName } from "./labels"

const msg = (id: string, agent: string, turn: string, roundOf: string | null, at: number, ms: number, steps: string[], text = "ok"): Message =>
  ({
    id, chatId: "c", role: "assistant", agentId: agent, text: steps.length === 1 && steps[0] === "zorel_pass" ? "" : text, model: null, error: null,
    steps: steps.map((tool) => ({ tool, args: "", status: "ok", result: "" })), attachments: [], switches: [], turnId: turn, changes: [], revertedAt: null,
    accountId: null, cost: null, inputTokens: 0, outputTokens: 0, durationMs: ms, roundOf, at
  }) as Message

describe("trace chip", () => {
  const ms = [
    msg("a", "lead", "t1", null, 10_000, 4_000, ["read", "thought", "reply"]),
    msg("b", "copy", "t2", "t1", 20_000, 8_000, ["edit", "run"]),
    msg("c", "data", "t3", "t1", 18_000, 2_000, ["zorel_pass"]),
    msg("d", "lead", "t4", null, 30_000, 1_000, [])
  ]
  it("counts a round's agents, work steps and span", () => {
    expect(round(ms, 0)).toEqual([0, 1, 2])
    expect(round(ms, 1)).toEqual([0, 1, 2])
    expect(round(ms, 3)).toEqual([3])
    const c = chip(ms, 0)
    expect([c.agents, c.steps, c.spanMs]).toEqual([3, 3, 14_000])
    expect(isPass(ms[2]!) && !isPass(ms[0]!)).toBe(true)
  })
  it("marks a failed step on the round and counts calls when no step ran", () => {
    const base = msg("b", "data", "t2", "t1", 20_000, 8_000, ["run"])
    const failing = { ...base, steps: [{ ...base.steps[0]!, status: "error" }] } as Message
    const c = chip([msg("a", "lead", "t1", null, 10_000, 4_000, []), failing], 0)
    expect([c.errors, c.ending]).toEqual([1, "failed"])
    expect(chip([msg("x", "lead", "t9", null, 5_000, 5_000, [])], 0)).toMatchObject({ steps: 0, replies: 1 })
  })
  it("treats a stop as grey, never as a failure", () => {
    expect(endingOf("interrupted")).toBe("stopped")
    expect(endingOf("boom")).toBe("failed")
    expect(endingOf(null)).toBe("done")
    expect(ending("boom", undefined)?.tone).toBe("danger")
    expect(ending("interrupted", undefined)?.tone).toBe("warning")
  })
  it("names the agent's budget period, or none when the agent is not known", () => {
    expect(ending("budget_limit", "day")?.text).toBe(t("chat.budgetLimit", { period: t("periodWord.day") }))
    expect(ending("budget_limit", undefined)?.text).toBe(t("chat.budgetLimitNoPeriod"))
  })
  it("words Continue with who waits", () => expect(continueText(["copy", "data"], "go on")).toBe("@copy @data go on"))
})

describe("a teammate's report", () => {
  it("reads its shape and leaves anything else as text", () => {
    const r = report("**Status:** done. **Result:** Added the tests. **Evidence:** 12 pass.\n\n[Open the task](#/chat/abc-1)")
    expect(r).toEqual({ status: "done", result: "Added the tests", evidence: "12 pass", task: "abc-1" })
    expect(report("Status: blocked; Result: no access\n[x](#/chat/t2)")).toMatchObject({ status: "blocked", evidence: "" })
    expect(report("Just text [x](#/chat/t2)")).toBeUndefined()
    expect(report("Status: done. Result: ok")).toBeUndefined()
  })
})

describe("rows", () => {
  const base = { chatId: "c", summary: "", memories: [] }
  const chat = (messages: Message[]) => ({ messages, notes: [], lives: [], approvals: [] })
  it("shows the empty row, then messages in time order, the summary first", () => {
    expect(wantedRows({ ...base, chat: chat([]) })).toEqual([{ kind: "empty", key: "empty" }])
    const rows = wantedRows({ ...base, summary: "earlier", chat: chat([msg("b", "a", "t", null, 2, 1, []), msg("a", "a", "t", null, 1, 1, [])]) })
    expect(rows.map((r) => r.key)).toEqual(["summary", "a", "b"])
  })
  it("an agent's own memory shows, the engine's does not", () => {
    const memory = (id: string, agentId: string | null) => ({ id, agentId, chatId: "c", kind: "fact", origin: "auto", state: "active", createdAt: 5 }) as never
    const rows = wantedRows({ ...base, memories: [memory("x", null), memory("y", "a")], chat: chat([msg("a", "a", "t", null, 1, 1, [])]) })
    expect(rows.map((r) => r.key)).toEqual(["a", "memory-y"])
    // Kept by the reply being written: under it, not between the question and it.
    const live = { ...chat([msg("a", "a", "t", null, 1, 1, [])]), lives: [{ turnId: "t1", agentId: "a" }] as never }
    expect(wantedRows({ ...base, memories: [memory("y", "a")], chat: live }).map((r) => r.key)).toEqual(["a", "t1", "memory-y"])
  })
  it.each([
    { name: "between the messages by its creation time", at: [1500], keys: ["a", "handoff-t1", "b"] },
    { name: "before the first message", at: [500], keys: ["handoff-t1", "a", "b"] },
    { name: "after the last message", at: [3000], keys: ["a", "b", "handoff-t1"] },
    { name: "two hand-offs in time order", at: [2500, 1500], keys: ["a", "handoff-t2", "b", "handoff-t1"] }
  ])("a hand-off sits $name", ({ at, keys }) => {
    const handoffs = at.map((createdAt, i) => ({ id: `t${i + 1}`, createdAt }))
    const rows = wantedRows({ ...base, handoffs, chat: chat([msg("a", "a", "t", null, 1000, 1, []), msg("b", "a", "t", null, 2000, 1, [])]) })
    expect(rows.map((r) => r.key)).toEqual(keys)
  })
  it("a chat with only a hand-off is not empty", () => {
    expect(wantedRows({ ...base, handoffs: [{ id: "t1", createdAt: 1 }], chat: chat([]) })).toEqual([{ kind: "handoff", key: "handoff-t1", id: "t1" }])
  })
  it("puts a command left running under the reply that left it, or under the reply still being written", () => {
    const wait = { id: "w", agentId: "a", startedAt: 1500, endedAt: null }
    const said = [msg("a", "a", "t", null, 1000, 1, []), msg("b", "a", "t", null, 2000, 1, []), msg("c", "a", "t", null, 3000, 1, [])]
    expect(wantedRows({ ...base, waits: [wait], chat: chat(said) }).map((r) => r.key)).toEqual(["a", "b", "wait-w", "c"])
    expect(wantedRows({ ...base, waits: [{ ...wait, startedAt: 3500 }], chat: { ...chat(said), lives: [{ turnId: "t1", agentId: "a" }] as never } }).map((r) => r.key)).toEqual(["a", "b", "c", "t1", "wait-w"])
    // Older than the messages loaded: on top while it runs, with its page once it ended.
    const page = { ...chat(said), hasOlder: true }
    expect(wantedRows({ ...base, waits: [{ ...wait, startedAt: 10 }, { ...wait, id: "x", startedAt: 5, endedAt: 9 }], chat: page }).map((r) => r.key)).toEqual(["wait-w", "a", "b", "c"])
  })
  it("handoffsOf takes the task chats of one parent", () => {
    const chats = [{ id: "x", parentId: "c", createdAt: 3 }, { id: "y", parentId: "other", createdAt: 4 }, { id: "c", parentId: null, createdAt: 1 }]
    expect(handoffsOf(chats, "c")).toEqual([{ id: "x", createdAt: 3 }])
  })
  it("a request whose reply isn't here closes the chat with its card; one of a running reply has no row", () => {
    const approvals = [{ id: "p1", turnId: "t1" }, { id: "p2", turnId: "gone" }] as never
    expect(wantedRows({ ...base, chat: { ...chat([msg("a", "a", "t", null, 1, 1, [])]), approvals, lives: [{ turnId: "t1" }] as never } }).map((r) => r.key)).toEqual(["a", "t1", "request-p2"])
  })
})

describe("small rules", () => {
  it("a reply continues the previous one only for the same agent within five minutes", () => {
    const a = msg("a", "x", "t1", null, 1000, 1, [])
    expect(continues([a, msg("b", "x", "t2", null, 2000, 1, [])], 1)).toBe(true)
    expect(continues([a, msg("b", "y", "t2", null, 2000, 1, [])], 1)).toBe(false)
    expect(continues([a, msg("b", "x", "t2", null, 1000 + 6 * 60_000, 1, [])], 1)).toBe(false)
  })
  it("names handles, mentions and who must join", () => {
    expect(handleOf("Ana María")).toBe("ana-maria")
    expect(mentions("hi @nova and `@code` @Atlas, a@b.c")).toEqual(["nova", "Atlas"])
    const callable = [{ id: "n1", name: "Nova" }, { id: "r1", name: "Rex" }, { id: "a1", name: "Atlas" }]
    expect(toJoin("@nova and @reviewers, @atlas", ["a1"], callable, [{ name: "Reviewers", agentIds: ["n1", "r1", "gone"] }])).toEqual(["n1", "r1"])
  })
  it("reads model names from ids", () => {
    expect(modelName("anthropic/claude-sonnet-5-5-20261001")).toBe("Sonnet 5.5")
    expect(modelName("claude-cli/opus")).toBe("Opus")
    expect(modelName("openai/gpt-x")).toBe("gpt-x")
  })
  it("reads the command out of a request", () => {
    expect(commandOf("run", '{"command":"bun test"}')).toBe("bun test")
    expect(commandOf("search", '{"query":"q"}')).toBe("search")
  })
  it("cuts the tail of a growing text at a word, reveals in steps, and finds on the model", () => {
    expect(lastWords("one two three four five", 12)).toBe("…four five")
    expect(lastWords("a  b", 10)).toBe("a b")
    expect(revealStep(0, 60)).toBe(10)
    expect(revealStep(58, 60)).toBe(59)
    expect(revealStep(60, 60)).toBe(60)
    const ms = [msg("a", "x", "t", null, 1, 1, [], "Café au lait"), msg("b", "x", "t", null, 2, 1, [], "tea")]
    expect(findMessages(ms, "cafe")).toEqual([0])
    expect(findMessages(ms, " ")).toEqual([])
  })
})

describe("turn marks", () => {
  const you = (id: string, text: string) => ({ ...msg(id, "a", "t", null, 1, 0, [], text), role: "user", agentId: null }) as Message
  it("lists each question with the start of its first answer, as plain lines", () => {
    const marks = turnMarks([
      you("q1", "como rodo ele em dev ?"),
      msg("a1", "lead", "t1", null, 2, 0, [], "**Você** quer saber:\n- como rodar o Zorel em modo de desenvolvimento"),
      you("q2", "a spec está atualizada ?"),
      you("q3", "   "),
      you("q4", "e agora?")
    ])
    expect(marks).toEqual([
      { id: "q1", title: "como rodo ele em dev ?", preview: "Você quer saber: como rodar o Zorel em modo de desenvolvimento" },
      { id: "q2", title: "a spec está atualizada ?" },
      { id: "q4", title: "e agora?" }
    ])
  })
  it("cuts a long question", () => {
    expect(turnMarks([you("q", "x".repeat(300))])[0]!.title).toHaveLength(120)
  })
})

describe("a question the agent asked", () => {
  const saved = (over: Partial<Step> = {}): Step => ({ tool: ASK_TOOL_NAME, args: '{"options":["a","b"]}', status: "ok", result: "8080", title: "Which port?", ...over })
  const live = (over: Partial<WorkStep> = {}): WorkStep =>
    ({ id: "s1", turnId: "t1", kind: "tool", title: "Which port?", detail: "", tool: ASK_TOOL_NAME, files: [], status: "ok", startedAt: 0, durationMs: null, changes: [], output: "8080", ...over }) as WorkStep
  const other = (tool: string): Step => ({ tool, args: "", status: "ok", result: "" })

  it("is the exact tool name, nothing that merely ends with it", () => {
    expect(isAskTool(ASK_TOOL_NAME)).toBe(true)
    expect([isAskTool("mcp__zorel__zorel_ask_user"), isAskTool(null), isAskTool(undefined), isAskTool("read")]).toEqual([false, false, false, false])
  })
  it("reads a saved step and a live one the same way", () => {
    expect(askedOf(saved(), "m1-q0")).toEqual({ id: "m1-q0", question: "Which port?", options: ["a", "b"], answer: "8080" })
    expect(askedOf(live())).toEqual({ id: "s1", question: "Which port?", options: [], answer: "8080" })
  })
  it("answers nothing for a skipped or failed question, and the raw arguments are never the question", () => {
    expect(askedOf(saved({ status: "refused", result: "" }), "x")?.answer).toBe("")
    expect(askedOf(live({ status: "error", output: "boom" }))?.answer).toBe("")
    expect(askedOf(saved({ title: undefined }), "x")).toBeUndefined()
    expect(askedOf(saved({ title: "  " }), "x")).toBeUndefined()
  })
  it("is not a card while the question still waits (its card is the question)", () => {
    expect(askedOf(live({ status: "waiting" }))).toBeUndefined()
    expect(askedOf(live({ status: "running" }))).toBeUndefined()
    expect(askedOf({ ...saved(), tool: "read" })).toBeUndefined()
  })
  it("cuts a run at each question: the questions on their own, the rest runs", () => {
    const parts = cutAtAnswers([other("a"), other("b"), saved(), saved({ result: "x" }), other("c")], (s) => `q-${s.result}`)
    expect(parts.map((p) => (p.kind === "asked" ? `asked:${p.asked.id}` : p.kind === "decided" ? "" : p.steps.map((s) => s.tool).join("+")))).toEqual(["a+b", "asked:q-8080", "asked:q-x", "c"])
    expect(cutAtAnswers([other("a")], () => "")).toEqual([{ kind: "steps", steps: [other("a")] }])
    expect(cutAtAnswers([], () => "")).toEqual([])
  })
  it("cuts a run at each answered request, those in a row together", () => {
    const [a, b, c, d] = [other("a"), other("b"), other("c"), other("d")]
    const receipt = (id: string) => ({ approval: { id }, outcome: "approved" }) as never
    const parts = cutAtAnswers([a!, b!, c!, d!], () => "", new Map([[b!, receipt("1")], [c!, receipt("2")]]))
    expect(parts.map((p) => (p.kind === "decided" ? p.items.map((x) => x.receipt.approval.id) : p.kind))).toEqual(["steps", ["1", "2"], "steps"])
  })
  it("leaves a question that cannot be shown inside its run", () => {
    expect(cutAtAnswers([other("a"), saved({ title: undefined })], () => "").map((p) => p.kind)).toEqual(["steps"])
    expect(cutAtAnswers([live({ status: "waiting" })], () => "").map((p) => p.kind)).toEqual(["steps"])
  })
})

describe("waitsOnCard", () => {
  const state = (pending: number, lives: string[], approvals: string[]) => ({ pending, lives: lives.map((turnId) => ({ turnId })), approvals: approvals.map((turnId) => ({ turnId })) }) as unknown as Parameters<typeof waitsOnCard>[0]
  it("holds only when every running reply has a card open and nothing is queued", () => {
    expect(waitsOnCard(state(0, ["t1", "t2"], ["t1", "t2", "t3"]))).toBe(true)
    expect(waitsOnCard(state(0, ["t1", "t2"], ["t1"]))).toBe(false)
    expect(waitsOnCard(state(1, ["t1"], ["t1"]))).toBe(false)
    expect(waitsOnCard(state(0, [], []))).toBe(false)
  })
})

describe("noteText: the lines for a dropped connection and a restart", () => {
  const names = { agents: [], accounts: [], models: [] }
  it("says the agent continues, in the app's words", () => {
    expect(noteText({ at: 1, kind: "continuing", turnId: "t1" }, names)).toBe(t("failover.continues"))
    expect(noteText({ at: 1, kind: "resumed", turnId: "t1" }, names)).toBe(t("failover.resumed"))
  })
})
