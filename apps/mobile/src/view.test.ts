import { describe, expect, test } from "bun:test"
import { type Agent, type Chat, DEFAULT_PERMISSIONS, isPassReply, type Message, type Project, type Task } from "@zorel/contracts"
import { ASK_TOOL_NAME, type Approval, type ChatStatus, type WorkStep } from "@zorel/contracts/events"
import { capabilityOf, SIGNED_CAPABILITIES } from "@zorel/contracts/capabilities"
import { mayCreate, modelPatch, overrideOf, powersOf, asksOf, looseAsks, barOf, chipLabel, chipOf, noteItem, rounds, rowTitle, stopOf, whyText, addressed, applyMention, isPicture, projectRows, byNewest, mentionables, mentionAt, skillsFor, skillToken, endingOf, homeFeed, memoryAgent, modelName, noteLine, mayDecide, memberNames, membersOf, mergeMessages, nobodyAnswers, newChatChoices, orderRecent, partOfDay, waitingItems, agentName, splitMine, phrase, previewOf, questionOptions, requestWords, rowState, unechoed, failedFiles, waitingCount, workingNow } from "./view"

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
  tokenBudget: null, budgetPeriod: "month",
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
  test("the chat's teammates in its order; archived and built-in agents left out", () => {
    const gone = agent("a3", "Rex", { archivedAt: 5 })
    const builder = agent("a4", "Installer", { builtin: "installer" })
    expect(membersOf({ agentIds: ["a2", "a3", "a1", "a4", "zz"] }, [ana, leo, gone, builder]).map((a) => a.id)).toEqual(["a2", "a1"])
  })
  test("a chat with no agent, or only gone ones, has nobody to answer", () => {
    const gone = agent("a3", "Rex", { archivedAt: 5 })
    expect(nobodyAnswers({ agentIds: [] }, [])).toBe(true)
    expect(nobodyAnswers({ agentIds: ["a3"] }, [ana, gone])).toBe(true)
    expect(nobodyAnswers({ agentIds: ["a1"] }, [])).toBe(false)
    expect(nobodyAnswers({ agentIds: ["a3", "a1"] }, [ana, gone])).toBe(false)
  })
  test("a new chat offers the agent used last first", () => {
    expect(newChatChoices([chat("x", 1, { agentIds: ["a1"] }), chat("y", 5, { agentIds: ["a2"] })], [ana, leo]).map((a) => a.id)).toEqual(["a2", "a1"])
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
})

const request = (id: string, over: Partial<Approval> = {}): Approval => ({
  id,
  chatId: "c1",
  turnId: "t1",
  stepId: null,
  agentId: "a1",
  kind: "tool",
  tool: "github_create_issue",
  summary: "Create an issue in zorel/zorel",
  args: "{}",
  cwd: null,
  alwaysKey: null,
  createdAt: 0,
  expiresAt: 0,
  ...over
})

describe("Pendências", () => {
  test("what waits lists requests and Sua vez tasks together, newest first", () => {
    const task = { id: "t1", updatedAt: 5 } as unknown as Task
    const items = waitingItems([request("1", { createdAt: 3 }), request("2", { createdAt: 9 })], [task])
    expect(items.map((i) => `${i.kind}:${i.key}`)).toEqual(["approval:2", "yourTurn:t1", "approval:1"])
    expect(waitingItems([], [])).toEqual([])
  })
  test("the server's words in the person's language, the summary when the catalog doesn't know them", () => {
    expect(phrase(undefined)).toBeUndefined()
    expect(phrase({ key: "approval.titles.nope.notAKey" })).toBeUndefined()
    const words = requestWords(request("1", { title: { key: "approval.titles.nope.notAKey" } }))
    expect(words).toEqual({ title: undefined, summary: "Create an issue in zorel/zorel", consequence: undefined, action: undefined })
  })
  test("a question's suggested answers, nothing when its args aren't a list", () => {
    expect(questionOptions(request("q", { kind: "question", args: JSON.stringify({ options: ["Sim", "", "Não", 3] }) }))).toEqual(["Sim", "Não"])
    expect(questionOptions(request("q", { args: "not json" }))).toEqual([])
    expect(questionOptions(request("q", { args: JSON.stringify({ options: "Sim" }) }))).toEqual([])
  })
  test("the newest request first", () => {
    expect(byNewest([request("old", { createdAt: 1 }), request("new", { createdAt: 9 })]).map((a) => a.id)).toEqual(["new", "old"])
  })
})

describe("Home", () => {
  test("the greeting follows the phone's hour", () => {
    expect([0, 11, 12, 17, 18, 23].map(partOfDay)).toEqual(["morning", "morning", "afternoon", "afternoon", "evening", "evening"])
  })
  test("working now: chats an agent works in, the latest first", () => {
    const now = { busy: { ...status("busy", "running"), updatedAt: 5 }, later: { ...status("later", "running"), updatedAt: 9 }, idle: status("idle", "idle") }
    expect(workingNow([chat("busy", 1), chat("idle", 2), chat("later", 3)], now).map((c) => c.id)).toEqual(["later", "busy"])
  })
  test("loading, then the sections with something in them, or Start here when nothing has anything", () => {
    expect(homeFeed({ loaded: false, pending: 3, working: 0, recent: 0 })).toEqual({ kind: "loading" })
    expect(homeFeed({ loaded: true, pending: 0, working: 0, recent: 0 })).toEqual({ kind: "start" })
    expect(homeFeed({ loaded: true, pending: 1, working: 0, recent: 2 })).toEqual({ kind: "sections", pending: true, working: false, recent: true })
  })
})

describe("notes between messages", () => {
  const at = 0
  test("a handoff names who passes and who takes; the router's says why; a stop is a card", () => {
    expect(noteLine({ at, kind: "handoff", from: "a1", to: ["a2"], via: "mention", reason: "precisa de design" }, [ana, leo])).toMatchObject({ from: "a1", to: ["a2"], reason: "precisa de design", switch: false })
    expect(noteLine({ at, kind: "handoff", from: null, to: ["a2"], via: "send_message" }, [ana, leo])?.text).toContain("Léo Lima")
    expect(noteLine({ at, kind: "handoff", from: "a1", to: ["a2"], via: "route", reason: "design" }, [ana, leo])).toMatchObject({ reason: undefined })
    expect(noteItem({ at, kind: "handoff", from: "a1", to: ["a2"], via: "limit", stop: "stall" }, [ana, leo], [])?.kind).toBe("stop") // a stop is a card, not a line
  })
  test("a model switch is a line with both models' names; a worktree isn't shown", () => {
    const line = noteLine({ at, kind: "failover", turnId: "t", switch: { fromModel: "claude-cli/opus", fromAccountId: null, toModel: "claude-cli/haiku", toAccountId: null, reason: "rate_limit", until: null } }, [ana])
    expect(line?.switch).toBe(true)
    expect(line?.text).toContain("opus")
    expect(line?.text).toContain("haiku")
    expect(noteLine({ at, kind: "worktree", agentId: "a1", branch: "b" }, [ana])).toBeUndefined()
    expect(noteLine({ at, kind: "remembered", memories: [] }, [ana])).toBeUndefined()
  })
  test("names and scopes", () => {
    expect(modelName("anthropic/claude-x")).toBe("claude-x")
    expect(modelName("opus")).toBe("opus")
    expect(memoryAgent("agent:a1")).toBe("a1")
    expect(memoryAgent("user")).toBeUndefined()
  })
})

describe("the box: @ and skills", () => {
  test("the mention under the cursor: after a space or at the start, until a space", () => {
    expect(mentionAt("@an", 3)).toEqual({ start: 0, query: "an" })
    expect(mentionAt("oi @lé", 6)).toEqual({ start: 3, query: "lé" })
    expect(mentionAt("oi @", 4)).toEqual({ start: 3, query: "" })
    expect(mentionAt("ana@x", 5)).toBeUndefined()
    expect(mentionAt("@ana feito", 10)).toBeUndefined()
  })
  test("picking someone writes their handle and moves the cursor past it", () => {
    expect(applyMention("oi @lé tudo", { start: 3, query: "lé" }, leo)).toEqual({ text: "oi @leo-lima tudo", cursor: 13 })
    expect(applyMention("@", { start: 0, query: "" }, ana)).toEqual({ text: "@ana ", cursor: 5 })
  })
  test("the chat's agents first, then the other teammates, filtered by what's typed", () => {
    const rex = agent("a3", "Rex", { title: "Revisor" })
    expect(mentionables([ana], [ana, leo, rex], "").map((x) => [x.agent.id, x.member])).toEqual([["a1", true], ["a2", false], ["a3", false]])
    expect(mentionables([ana], [ana, leo, rex], "rev").map((x) => x.agent.id)).toEqual(["a3"])
  })
  test("skills in reach: kept, of the person, the project or the chat's agents", () => {
    const skill = (id: string, scope: string, state = "active", kind = "skill") => ({ id, scope, kind, state, title: `Post ${id}`, text: "", origin: "manual", chatId: null, createdAt: 0, confirmedAt: 0 }) as never
    const list = [skill("u", "user"), skill("p", "project:p1"), skill("o", "project:p2"), skill("a", "agent:a1"), skill("f", "user", "forgotten"), skill("m", "user", "active", "fact")]
    expect(skillsFor(list, { projectId: "p1", agentIds: ["a1"] }).map((m: { id: string }) => m.id)).toEqual(["u", "p", "a"])
    expect(skillToken({ title: "Post de lançamento" })).toBe("$post-de-lancamento")
  })
})

describe("shared channels", () => {
  const owners = { people: [{ personId: "p1", role: "owner" as const }, { personId: "p2", role: "member" as const }] }
  test("an approval goes to its requester", () => {
    expect(mayDecide({ personId: "p2" }, "p2", owners)).toBe(true)
    expect(mayDecide({ personId: "p1" }, "p2", owners)).toBe(false)
  })
  test("a routine's approval goes to the owners; one computer decides everything", () => {
    expect(mayDecide({ personId: null }, "p1", owners)).toBe(true)
    expect(mayDecide({ personId: null }, "p2", owners)).toBe(false)
    expect(mayDecide({ personId: "p1" }, undefined, undefined)).toBe(true)
  })
  test("members list the people by name, then the agents", () => {
    const people = [{ userId: "p1", name: "Ana" }, { userId: "p2", name: "Rui" }]
    expect(memberNames(owners, people, ["Rex"])).toEqual(["Ana", "Rui", "Rex"])
    expect(memberNames({ people: [] }, [], ["Rex"])).toEqual(["Rex"])
  })
  test("an agent's name, the assistant when it is gone", () => {
    expect(agentName([{ id: "a1", name: "Ana" }], "a1")).toBe("Ana")
    expect(agentName([], null)).toBe(agentName([], "x"))
  })
})

describe("approvals that wait on me", () => {
  const chats = [{ id: "c1", people: [{ personId: "p1", role: "owner" as const }] }] as unknown as Chat[]
  const ap = (personId: string | null, chatId = "c1") => ({ personId, chatId })
  test("mine = my own, or a routine's in a channel I own; the rest are others'", () => {
    const list = [ap("p1"), ap("p2"), ap(null)]
    expect(splitMine(list, "p1", chats)).toEqual({ mine: [list[0], list[2]], others: [list[1]] })
    expect(splitMine(list, "p2", chats)).toEqual({ mine: [list[1]], others: [list[0], list[2]] })
  })
  test("a local server counts everything", () => {
    const list = [ap("p1"), ap("p2")]
    expect(splitMine(list, undefined, undefined)).toEqual({ mine: list, others: [] })
  })
})

describe("isPicture", () => {
  test("a raster picture is a picture by its mime, or by its name when the mime is missing", () => {
    expect(isPicture({ name: "a.bin", mime: "image/png" })).toBe(true)
    expect(isPicture({ name: "foto.JPG" })).toBe(true)
    expect(isPicture({ name: "foto.heic-ish", mime: "image/heic" })).toBe(false) // only the raster types the desktop shows
  })
  test("an SVG, a page or any other file is a chip, never a picture", () => {
    expect(isPicture({ name: "logo.svg", mime: "image/svg+xml" })).toBe(false)
    expect(isPicture({ name: "pagina.html", mime: "text/html" })).toBe(false)
    expect(isPicture({ name: "notas.pdf", mime: "application/pdf" })).toBe(false)
  })
})

describe("Projetos", () => {
  const project = (id: string, createdAt: number): Project => ({ id, name: id, brief: "", path: null, agentIds: [], teamIds: [], sharedBrowser: false, createdAt })
  test("each project with its own standalone channels, the working ones counted, the newest touched first", () => {
    const chats = [chat("a1", 10, { projectId: "p1" }), chat("a2", 40, { projectId: "p1" }), chat("a3", 90, { projectId: "p1", parentId: "a1" }), chat("b1", 20, { projectId: "p2" }), chat("loose", 99)]
    const rows = projectRows([project("p1", 1), project("p2", 2), project("p3", 500)], chats, { a2: status("a2", "running") })
    expect(rows.map((r) => r.project.id)).toEqual(["p3", "p1", "p2"])
    expect(rows[1]).toMatchObject({ working: 1, lastAt: 40 })
    expect(rows[1].channels.map((c) => c.id)).toEqual(["a1", "a2"])
    expect(rows[2]).toMatchObject({ working: 0, lastAt: 20 })
  })
  test("a project with no channel is dated by its creation", () => {
    expect(projectRows([project("empty", 7)], [], {})[0]).toMatchObject({ channels: [], working: 0, lastAt: 7 })
  })
})

describe("turn trace (spec 035)", () => {
  const step = (tool: string, status: "ok" | "error" = "ok") => ({ tool, args: "", status, result: "" })
  const asker = message("m1", "assistant", "plan", { agentId: "a1", turnId: "t1", at: 10_000, durationMs: 8_000, steps: [step("read"), step("thought"), step("reply")] })
  const mate = message("m2", "assistant", "done", { agentId: "a2", turnId: "t2", roundOf: "t1", at: 30_000, durationMs: 5_000, steps: [step("run", "error"), step("edit")] })
  const pass = message("m3", "assistant", "", { agentId: "a2", turnId: "t3", roundOf: "t1", at: 31_000, durationMs: 1_000, steps: [step("zorel_pass")] })

  test("a pass has no text and called zorel_pass", () => {
    expect(isPassReply(pass)).toBe(true)
    expect(isPassReply(mate)).toBe(false)
  })

  test("a round is the asker's reply and the replies that name its turn", () => {
    const roundOf = rounds([message("u", "user", "oi"), asker, mate, pass])
    expect(roundOf(mate).map((m) => m.id)).toEqual(["m1", "m2", "m3"])
    expect(roundOf(asker).map((m) => m.id)).toEqual(["m1", "m2", "m3"])
    const alone = message("m9", "assistant", "x", { turnId: "t9" })
    expect(rounds([alone])(alone)).toEqual([alone])
  })

  test("the chip counts the round's agents, work steps (no thought, reply or pass), span and errors", () => {
    const chip = chipOf([asker, mate, pass])
    expect(chip).toEqual({ agents: 2, steps: 3, calls: 3, durationMs: 29_000, errors: 1, state: "failed" })
    const label = chipLabel(chip)
    expect(label.label).toBe("2 agents · 3 steps")
    expect(label.failed).toBe("1 error")
    expect(chipLabel(chipOf([message("x", "assistant", "hi", { at: 4000, durationMs: 4000 })])).label).toBe("1 call")
    expect(chipOf([message("x", "assistant", "hi", { error: "cancelled" })]).state).toBe("stopped")
  })

  test("the server's why and rows, worded: who asked, the router, the lead's fallback, you; kinds named, steps by their words", () => {
    expect(whyText({ kind: "asked", agentId: "a1" }, [ana, leo])).toBe("Ana asked")
    expect(whyText({ kind: "fallback" }, [ana])).toBe("Lead (the router didn't decide)")
    expect(whyText({ kind: "router", note: "handles data" }, [ana])).toBe("Picked by the router: handles data")
    expect(whyText({ kind: "you" }, [ana])).toBe("You called")
    const row = { kind: "tool" as const, title: "Read a.ts", startedAt: 0, endedAt: 1, slowest: false, call: null, stepId: "s", switch: null }
    expect(rowTitle(row)).toBe("Read a.ts")
    expect(rowTitle({ ...row, kind: "model", title: "" })).not.toBe("")
    expect(barOf({ startedAt: 5000, endedAt: 10_000 }, 0, 20_000)).toEqual({ left: 0.25, width: 0.25 })
    expect(barOf({ startedAt: 0, endedAt: 0 }, 0, 20_000).width).toBe(0.01)
  })

  test("a chain stop: the reason's sentence, who waits, the mentions it sends and whether you went on", () => {
    const note = { at: 100, kind: "handoff" as const, from: "a1", to: ["a1", "a2"], via: "limit" as const, stop: "repeat" as const }
    const stop = stopOf(note, [ana, leo], [message("u", "user", "oi", { at: 50 })])
    expect(stop.text).toContain("repeated the same request")
    expect(stop.waiting).toEqual(["Ana", "Léo Lima"])
    expect(stop.send).toBe("@ana @leo-lima continue")
    expect(stop.continuedAt).toBeUndefined()
    expect(stopOf(note, [ana, leo], [message("u", "user", "go", { at: 200 })]).continuedAt).toBe(200)
    expect(stopOf({ ...note, to: [], stop: "budget" }, [ana], []).send).toBeUndefined()
    expect(noteItem(note, [ana, leo], [])?.kind).toBe("stop")
  })
})

describe("what an agent asked, in the reply that asked", () => {
  const ask = (id: string, over: Partial<Approval> = {}): Approval => ({ id, chatId: "c1", turnId: "t1", stepId: null, agentId: "a1", kind: "command", tool: "run", summary: id, args: "{}", cwd: null, alwaysKey: null, createdAt: 5, expiresAt: 9, ...over })
  const question = ask("q", { kind: "question", tool: ASK_TOOL_NAME, stepId: "s1", summary: "Which one?", args: '{"options":["A","B"]}' })
  const kinds = (asks: ReadonlyArray<{ kind: string; key: string }>) => asks.map((a) => `${a.kind} ${a.key}`)

  test("a saved reply keeps its question with the answer, or as skipped, and only its own requests", () => {
    const steps = [
      { tool: "read", args: "", status: "ok" as const, result: "x", title: "Read" },
      { tool: ASK_TOOL_NAME, args: '{"options":["A","B"]}', status: "ok" as const, result: "B", title: "Which one?" },
      { tool: ASK_TOOL_NAME, args: "{}", status: "refused" as const, result: "", title: "And when?" }
    ]
    const receipts = [{ approval: question, outcome: "approved" as const }, { approval: ask("ran"), outcome: "denied" as const }, { approval: ask("other", { turnId: "t2" }), outcome: "approved" as const }]
    const asks = asksOf("t1", steps, { approvals: [ask("open"), ask("elsewhere", { turnId: "t2" })], receipts })
    expect(kinds(asks)).toEqual(["asked t1-1", "asked t1-2", "decided ran", "open open"])
    expect(asks[0]).toMatchObject({ question: "Which one?", options: ["A", "B"], answer: "B" })
    expect(asks[1]).toMatchObject({ options: [], answer: "" })
    expect(asksOf(null, steps, { approvals: [ask("routine", { turnId: null })], receipts: [] })).toEqual([])
  })

  test("a live question is the open card while it waits, then its answer with the request's options", () => {
    const step = { id: "s1", turnId: "t1", kind: "tool", title: "Which one?", detail: "", tool: ASK_TOOL_NAME, files: [], status: "waiting", startedAt: 0, durationMs: null, changes: [], output: "" } as WorkStep
    expect(kinds(asksOf("t1", [step], { approvals: [question], receipts: [] }))).toEqual(["open q"])
    const after = asksOf("t1", [{ ...step, status: "ok", output: "My own" }], { approvals: [], receipts: [{ approval: question, outcome: "approved" }] })
    expect(after).toMatchObject([{ kind: "asked", options: ["A", "B"], answer: "My own" }])
  })

  test("one no reply on screen asked stands alone: what waits last, what was answered at its time", () => {
    const routine = ask("routine", { turnId: null, agentId: "a2" })
    const passed = message("m", "assistant", "", { turnId: "t3", steps: [{ tool: "zorel_pass", args: "", status: "ok", result: "" }] })
    const saved = message("m1", "assistant", "done", { turnId: "t1" })
    const receipts = [
      { approval: ask("drawn"), outcome: "approved" as const, at: 7 },
      { approval: { ...question, turnId: "t3" }, outcome: "approved" as const, reason: "A", at: 8 }
    ]
    const loose = looseAsks([saved, passed], [{ turnId: "t4" }], { approvals: [routine, ask("live", { turnId: "t4" })], receipts })
    expect(loose).toMatchObject([
      { at: 8, agentId: "a1", ask: { kind: "asked", question: "Which one?", answer: "A" } },
      { at: undefined, agentId: "a2", ask: { kind: "open", key: "routine" } }
    ])
  })
})

test("changing the model names an account only when the account changes, since that is what goes signed", () => {
  const chat = { model: "claude-cli/opus", accountId: null }
  const pickOf = (model: string, accountId: string | null) => modelPatch(chat, { model, accountId, pinned: true, effort: null })
  const signed = (body: unknown) => SIGNED_CAPABILITIES.has(capabilityOf("PATCH", "/api/chats/c1", { body, deviceId: "d" }))
  expect(signed(pickOf("claude-cli/sonnet", null))).toBe(false)
  expect(pickOf("claude-cli/sonnet", "work")).toEqual({ model: "claude-cli/sonnet", modelPinned: true, effort: null, accountId: "work" })
  expect(signed(pickOf("claude-cli/sonnet", "work"))).toBe(true)
  // Another provider ignores this one's account: nothing to clear. The same provider goes back to its default: signed.
  const onWork = { model: "claude-cli/opus", accountId: "work" }
  expect("accountId" in modelPatch(onWork, { model: "codex-cli/gpt", accountId: null, pinned: true, effort: null })).toBe(false)
  expect("accountId" in modelPatch(onWork, { model: "claude-cli/opus", accountId: null, pinned: true, effort: null })).toBe(true)
})

test("Create sends only what the person changed on a proposed agent", () => {
  const draft = { name: "Lia", title: "Revisora", description: "Revisa textos.", instructions: "Leia tudo.", model: "claude-cli/opus", access: "workspace" as const, permissions: { web: true, browser: false, grants: { m1: "read" as const, m2: "none" as const }, always: ["x"] }, reason: "" }
  expect(overrideOf(draft, undefined)).toEqual({})
  expect(overrideOf(draft, { ...draft, title: "Revisora " })).toEqual({})
  expect(overrideOf(draft, { ...draft, name: " Bia ", access: "ask", instructions: " " })).toEqual({ name: "Bia", access: "ask", instructions: "Revisa textos." })
  expect(overrideOf(draft, { ...draft, permissions: { ...draft.permissions, browser: true } })).toEqual({ permissions: { ...draft.permissions, browser: true } })
  expect(powersOf(draft.permissions)).toBe(2)
  expect([mayCreate(draft), mayCreate({ ...draft, name: " " }), mayCreate({ ...draft, description: "", instructions: " " })]).toEqual([true, false, false])
})

test("a send keeps the files whose upload failed, and only those", () => {
  expect(failedFiles([{ key: "a", state: "ready" }, { key: "b", state: "failed" }])).toEqual([{ key: "b", state: "failed" }])
})
