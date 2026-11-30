import { describe, expect, it } from "vitest"
import type { Message } from "../types"
import { chip, continueText, continues, endingOf, findMessages, isPass, lastWords, report, revealStep, round, wantedRows, commandOf, extraArgs, ending } from "./rules"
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
    expect(ending("boom")?.tone).toBe("danger")
    expect(ending("interrupted")?.tone).toBe("warning")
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
  })
  it("the Builder's conversation shows its intro, then its cards", () => {
    expect(wantedRows({ ...base, builder: { busy: false }, chat: chat([]) })[0]?.kind).toBe("intro")
    expect(wantedRows({ ...base, builder: { busy: true }, chat: chat([msg("a", "a", "t", null, 1, 1, [])]) }).at(-1)?.kind).toBe("creating")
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
  it("shows a receipt's command and only the arguments it hides", () => {
    expect(commandOf("run", '{"command":"bun test"}')).toBe("bun test")
    expect(commandOf("search", '{"query":"q"}')).toBe("search")
    expect(extraArgs("run", '{"command":"bun test"}', "bun test")).toBeUndefined()
    expect(extraArgs("search", '{"query":"q"}', "search")).toBeDefined()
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
