import { expect, test } from "vitest"
import { agent, ask, chat, status, suggestion, task } from "./fixtures"
import { callable, columnTakes, defaultAgent, dropOn, inSentence, keeps, lastUsed, minutesLeft, newTask, GROUPS, inGroup, isYours, recentlyClosed, stateOf, suggestionExpired, workChat } from "./rules"

const none = {}
const at = (statuses: ReturnType<typeof status>[]) => Object.fromEntries(statuses.map((s) => [s.chatId, s]))

test("the live state follows the priority order", () => {
  expect(stateOf(task({ outcome: "done" }), [ask("tc1")], none)).toBe("needs")
  expect(stateOf(task({ outcome: "blocked" }), [ask("other")], none)).toBe("blocked")
  expect(stateOf(task({ outcome: "done" }), [], at([status()]))).toBe("yours")
  expect(stateOf(task(), [], at([status()]))).toBe("working")
  const waits = [{ agentId: "a1", on: ["a2"], taskChatId: null }]
  expect(stateOf(task({ outcome: "partial" }), [], at([status({ state: "idle", waits })]))).toBe("waiting")
  expect(stateOf(task(), [], none)).toBe("queued")
  expect(stateOf(task({ closed: "done", outcome: "done" }), [ask("tc1")], none), "a closed task is Done, whatever else").toBe("done")
})

test("a task whose agent left a command running waits for it, unless something says more", () => {
  const running = [{ chatId: "tc1", why: "Test suite", until: null }] as never
  expect(stateOf(task(), [], none, running)).toBe("waiting")
  expect(stateOf(task({ outcome: "partial" }), [], at([status({ state: "idle" })]), running)).toBe("waiting")
  expect(stateOf(task(), [], at([status()]), running)).toBe("working")
  expect(stateOf(task(), [ask("tc1")], none, running)).toBe("needs")
  expect(stateOf(task({ taskChatId: null, chatId: "tc1" }), [], none, running), "a planned task has nothing running").toBe("queued")
  expect([inSentence("Test suite"), inSentence("CI checks"), inSentence("E2E")]).toEqual(["test suite", "CI checks", "E2E"])
})

test("a task whose agent waits for a time is waiting too", () => {
  expect(stateOf(task(), [], none, [{ chatId: "tc1", why: "Look again", until: 900 }] as never)).toBe("waiting")
})

test("an approval of another agent in the chat does not ask on this task's behalf", () => {
  expect(stateOf(task(), [ask("tc1", "a2")], at([status()]))).toBe("working")
  expect(stateOf(task(), [ask("tc1", undefined)], none), "an approval with no agent asks everyone").toBe("needs")
})

test("a task with no chat of its own works in the chat it came from", () => {
  expect(workChat(task({ taskChatId: null }))).toBe("c1")
  expect(workChat(task())).toBe("tc1")
  expect(stateOf(task({ taskChatId: null }), [ask("c1")], none)).toBe("needs")
})

test("the open states come in the order the groups are drawn", () => {
  expect(GROUPS.flatMap((g) => g.states)).toEqual(["needs", "blocked", "yours", "working", "waiting", "queued"])
  expect(inGroup([{ state: "yours" as const }, { state: "queued" as const }, { state: "needs" as const }], GROUPS[0].states).map((o) => o.state)).toEqual(["needs", "yours"])
})

test("a new task is trimmed, checked and comes from one place", () => {
  const chatPlace = { kind: "chat", id: "c1" } as const
  expect(newTask("  Fix it ", "  ", "a1", chatPlace, true), "an empty detail is left out").toEqual({ body: { agentId: "a1", chatId: "c1", start: true, title: "Fix it" } })
  expect(newTask("T", " why ", "a1", { kind: "project", id: "p1" }, false)).toEqual({ body: { agentId: "a1", detail: "why", projectId: "p1", start: false, title: "T" } })
  const problem = (t: string, d: string, a: string | null, p: Parameters<typeof newTask>[3]) => ("problem" in newTask(t, d, a, p, true) ? (newTask(t, d, a, p, true) as { problem: string }).problem : null)
  expect(problem("   ", "", "a1", chatPlace)).toBe("title")
  expect(problem("x".repeat(201), "", "a1", chatPlace)).toBe("title")
  expect(problem("x".repeat(200), "", "a1", chatPlace)).toBeNull()
  expect(problem("T", "x".repeat(8001), "a1", chatPlace)).toBe("detail")
  expect(problem("T", "", null, chatPlace)).toBe("agent")
  expect(problem("T", "", "", chatPlace)).toBe("agent")
  expect(problem("T", "", "a1", null)).toBe("place")
})

test("the default agent is the channel's lead, else the last used", () => {
  const old = chat({ id: "c1", agentIds: ["a2", "a1"], lastAt: 1 })
  const recent = chat({ id: "c2", agentIds: ["a3"], lastAt: 9 })
  const chats = [old, recent]
  const ids = ["a1", "a2", "a3"]
  expect(defaultAgent(old, chats, ids)).toBe("a2")
  expect(defaultAgent(null, chats, ids)).toBe("a3")
  expect(defaultAgent(old, chats, ["a1", "a3"]), "a lead that can't answer there is skipped").toBe("a1")
  expect(lastUsed([], ids), "no chats: the first callable").toBe("a1")
  expect(lastUsed(chats, [])).toBeNull()
})

test("only teammates of the place can take a task", () => {
  const agents = [agent("a1"), agent("zorel", { builtin: "installer" }), agent("old", { archivedAt: 5 }), agent("p1only"), agent("p2only")]
  expect(callable(agents, ["p1only", "zorel"]).map((a) => a.id)).toEqual(["p1only"]) // placed there (spec 041)
  expect(callable(agents, null).map((a) => a.id)).toEqual(["a1", "p1only", "p2only"])
})

test("your turn is the open task that is done", () => {
  expect([task({ outcome: "done" }), task(), task({ outcome: "blocked" })].filter(isYours)).toHaveLength(1)
})

test("the filters narrow by channel and agent", () => {
  const t = task({ chatId: "c1", agentId: "a1" })
  expect(keeps(t, { channel: null, agent: null })).toBe(true)
  expect(keeps(t, { channel: "c1", agent: "a1" })).toBe(true)
  expect(keeps(t, { channel: "c2", agent: null })).toBe(false)
  expect(keeps(t, { channel: null, agent: "a2" })).toBe(false)
})

test("only the last seven days of closed tasks are shown", () => {
  const now = 100 * 86_400_000
  const closed = [task({ id: "new", closed: "done", closedAt: now - 86_400_000 }), task({ id: "old", closed: "done", closedAt: now - 8 * 86_400_000 }), task({ id: "nodate", closed: "done", closedAt: null, updatedAt: now - 1000 })]
  expect(recentlyClosed(closed, now).map((t) => t.id)).toEqual(["new", "nodate"])
})

test("a card moves only to and from Done; any other drop is refused", () => {
  expect(dropOn(false, true), "an open card on Done closes it").toBe("close")
  expect(dropOn(true, false), "a closed card on a live column reopens it").toBe("reopen")
  expect(dropOn(false, false), "an open card on another live column springs back").toBe("refuse")
  expect(dropOn(true, true)).toBe("none")
  expect([columnTakes(false, true), columnTakes(false, false), columnTakes(true, false), columnTakes(true, true)]).toEqual([true, false, true, false])
})

test("a suggestion expires by its expiry time and says how long it stays", () => {
  expect(suggestionExpired(suggestion({ expiresAt: 1000 }), 999)).toBe(false)
  expect(suggestionExpired(suggestion({ expiresAt: 1000 }), 1000)).toBe(true)
  expect(suggestionExpired(suggestion({ expiresAt: null }), 1e15), "no expiry: stays").toBe(false)
  expect(minutesLeft(10 * 60_000, 5 * 60_000 - 1)).toBe(6)
  expect(minutesLeft(10 * 60_000, 0)).toBe(10)
})
