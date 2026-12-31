import { describe, expect, it } from "vitest"
import type { Task } from "../../tasks/types"
import type { Approval, ChatStatus, Message, Wait } from "../types"
import { wantedRows } from "./rules"
import { askedIn, foldedOf, leftOf, resultOf, worksOf } from "./works"

const task = (id: string, over: Partial<Task> = {}): Task =>
  ({ id, title: id, chatId: "c", taskChatId: `chat-${id}`, agentId: "copy", byAgentId: "lead", requestId: "ask", closed: null, outcome: null, chatTitle: "Launch", createdAt: 100, updatedAt: 100, closedAt: null, ...over }) as Task
const message = (id: string, at: number, over: Partial<Message> = {}): Message => ({ id, chatId: "c", role: "assistant", agentId: "lead", text: "On it.", steps: [], switches: [], changes: [], at, ...over }) as Message
const status = (chatId: string, over: Partial<ChatStatus> = {}): ChatStatus => ({ chatId, state: "running", agentId: "copy", label: "", unread: false, updatedAt: 1, ...over }) as ChatStatus
const question = (id: string, chatId: string, createdAt = 1) => ({ id, chatId, agentId: "copy", kind: "question", createdAt }) as Approval
const asked = message("ask", 50, { role: "user", agentId: null, text: "Launch posts\nplease" })
const reported = (id: string, at: number, text = "Status: done. Result: Two posts. Evidence: read twice.") => message(`r-${id}`, at, { agentId: "copy", text: `${text}\n\n[Open the task](#/chat/chat-${id})` })

const works = (tasks: Task[], { messages = [asked, message("split", 150)], approvals = [] as Approval[], statuses = {} as Record<string, ChatStatus>, running = [] as Wait[] } = {}) => worksOf({ chatId: "c", tasks, messages, approvals, statuses, running })
const done = { closed: null, outcome: "done" } as const

describe("the card of a request", () => {
  it("says about how long is left at the pace so far, once a tenth is done and while somebody is on it", () => {
    const min = 60_000
    const left = (parts: Task[], minutes: number, on = true) => { const work = works(parts, { statuses: on ? { "chat-b": status("chat-b") } : {} })[0]!; return leftOf(work, work.startedAt + minutes * min) }
    expect(left([task("a", done), task("b")], 6)).toBe(6 * min)
    expect(left([task("a", done), task("b")], 54)).toBe(55 * min) // to the 5 minutes
    expect(left([task("a", done), task("b")], 0)).toBe(min)
    expect(left([task("a"), task("b")], 54)).toBeUndefined() // nothing proven yet
    expect(left([task("a", done), task("b")], 54, false)).toBeUndefined() // nobody on it
  })

  it("is for two parts or more; one hand-off, a routine's or an old task keep their line", () => {
    expect(works([task("a")])).toEqual([])
    expect(works([task("a"), task("r", { kind: "review" })])).toEqual([])
    expect(works([task("a", { requestId: null }), task("b", { requestId: null })])).toEqual([])
    expect(works([task("a"), task("b")])).toHaveLength(1)
    expect(works([task("a"), task("b"), task("c", { requestId: "other" }), task("d", { requestId: "other" })]).map((w) => w.id)).toEqual(["ask", "other"])
  })

  it("is named after the lead's goal, else what was asked, on one line", () => {
    expect(works([task("a"), task("b")])[0]!.title).toBe("Launch posts please")
    const [work] = works([task("goal", { title: "Launch week", taskChatId: null, agentId: "lead" }), task("a"), task("b")])
    expect([work!.title, work!.parts.map((p) => p.task.id)]).toEqual(["Launch week", ["a", "b"]])
  })

  it("says how each part stands", () => {
    const parts = [
      task("queued"), task("working"), task("needs"), task("ready", done), task("closed", { closed: "done" }), task("dropped", { closed: "dropped" }),
      task("blocked", { outcome: "blocked" }), task("failed"), task("partial", { outcome: "partial" })
    ]
    const [work] = works(parts, { approvals: [question("q", "chat-needs")], statuses: { "chat-working": status("chat-working"), "chat-failed": status("chat-failed", { state: "failed" }) } })
    expect(work!.parts.map((p) => p.state)).toEqual(["queued", "working", "needs", "ready", "ready", "dropped", "blocked", "failed", "partial"])
    expect([work!.ready, work!.total, work!.ended]).toEqual([2, 8, false])
    expect(askedIn([work!])).toMatchObject([{ approval: { id: "q" }, about: "needs" }])
  })

  it("a part whose agent left a command running waits for it, and isn't in line; one that asks or works says so first", () => {
    const suite = (chatId: string) => ({ id: `w-${chatId}`, chatId, why: "Test suite", until: null, state: "running" }) as Wait
    const [work] = works([task("a"), task("b"), task("c"), task("d", done)], {
      running: ["chat-a", "chat-b", "chat-c", "chat-d"].map(suite), approvals: [question("q", "chat-b")], statuses: { "chat-c": status("chat-c") }
    })
    expect(work!.parts.map((p) => [p.state, p.wait?.id])).toEqual([["waiting", "w-chat-a"], ["needs", undefined], ["working", undefined], ["ready", undefined]])
    expect(work!.ended).toBe(false)
  })

  it("a part whose agent waits for a time is waiting too, and carries the time", () => {
    const later = { id: "w", chatId: "chat-a", why: "Look again", until: 900, state: "running" } as Wait
    expect(works([task("a"), task("b")], { running: [later] })[0]!.parts.map((p) => [p.state, p.wait?.until])).toEqual([["waiting", 900], ["queued", undefined]])
  })

  it("measures what is proven: subtasks, else the items with a proof, and never 100 before the end", () => {
    const sub = (id: string, over: Partial<Task> = {}) => task(id, { chatId: "chat-a", taskChatId: null, byAgentId: "copy", agentId: "bia", ...over })
    const checked = task("b", { checks: [{ text: "x", proof: "seen" }, { text: "y", proof: null }] } as Partial<Task>)
    const [work] = works([task("a"), checked, task("c", done), sub("s1", done), sub("s2"), sub("s3", { closed: "dropped" })])
    expect(work!.percent).toBe(66) // (1/2 + 1/2 + 1) / 3
    expect(work!.parts[0]).toMatchObject({ agentIds: ["copy", "bia"], subs: [{ id: "s1" }, { id: "s2" }] })
    expect(works([task("a", done), task("b", done), task("c", { checks: [{ text: "x", proof: "p" }] } as Partial<Task>)])[0]).toMatchObject({ percent: 100, ended: false, ready: 2 })
  })

  it("ends when every part is ready and no review runs, and opens again when the plan grows", () => {
    const both = [task("a", done), task("b", { ...done, updatedAt: 400 })]
    const messages = [asked, message("split", 150), reported("a", 300), reported("b", 410)]
    expect(works(both, { messages })[0]).toMatchObject({ ended: true, percent: 100, startedAt: 50, endedAt: 410 })
    expect(works([...both, task("r", { kind: "review", agentId: "rev" })], { messages })[0]).toMatchObject({ ended: false, total: 2 })
    expect(works([...both, task("r", { kind: "review", agentId: "rev", ...done })], { messages })[0]!.ended).toBe(true)
    const grown = works([...both, task("late", { createdAt: 500 })], { messages })[0]!
    expect([grown.ended, grown.percent, grown.parts.map((p) => p.isNew)]).toEqual([false, 66, [false, false, true]])
  })

  it("keeps one line for the rounds of a review", () => {
    const review = (id: string, over: Partial<Task>) => task(id, { kind: "review", agentId: "rev", ...over })
    const [work] = works([task("a"), task("b"), review("r1", { ...done, verdict: "changes_requested" } as Partial<Task>), review("r2", {})])
    expect(work!.parts.map((p) => p.task.id)).toEqual(["a", "b", "r2"])
  })
})

describe("the card in the timeline", () => {
  const input = (messages: Message[], tasks: Task[], lives: unknown[] = [], hasOlder = false) => {
    const made = works(tasks, { messages })
    const chat = { messages, notes: [], lives, approvals: [], hasOlder } as never
    return wantedRows({ chat, chatId: "c", summary: "", memories: [], handoffs: tasks.map((x) => ({ id: x.taskChatId!, createdAt: x.createdAt })), works: made, folded: foldedOf(made) }).map((r) => r.key)
  }
  it("stands under the reply that split the request, in place of the hand-off lines and the reports", () => {
    expect(input([asked, message("split", 150), reported("a", 300), message("end", 350)], [task("a"), task("b")])).toEqual(["ask", "split", "work-ask", "end"])
  })
  it("is under the reply while it is still being written", () => {
    expect(input([asked], [task("a"), task("b")], [{ turnId: "t1", agentId: "lead" }])).toEqual(["ask", "t1", "work-ask"])
  })
  it("is on top of what is loaded when the request is older and goes on; ended, it waits for its page", () => {
    expect(input([message("later", 900)], [task("a"), task("b")], [], true)).toEqual(["work-ask", "later"])
    expect(input([message("later", 900)], [task("a", done), task("b", done)], [], true)).toEqual(["later"])
  })
  it("leaves a hand-off alone as it was, its report too, and a teammate's question", () => {
    expect(input([asked, message("split", 150), reported("a", 300)], [task("a")])).toEqual(["ask", "handoff-chat-a", "split", "r-a"])
    expect(input([asked, message("split", 150), reported("a", 300, 'Question about "a": which one?')], [task("a"), task("b")])).toContain("r-a")
  })
})

it("reads what came of a part from its last report, whatever its shape", () => {
  const messages = [reported("a", 200, "Status: partial. Result: One."), reported("a", 300), reported("b", 310, "Here it is, all of it.")]
  expect(resultOf(messages, "chat-a")).toEqual({ text: "Two posts", evidence: "read twice" })
  expect(resultOf(messages, "chat-b")).toEqual({ text: "Here it is, all of it.", evidence: "" })
  expect(resultOf(messages, "chat-c")).toBeUndefined()
})
