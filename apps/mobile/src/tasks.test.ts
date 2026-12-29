import { describe, expect, test } from "bun:test"
import type { Task, Wait } from "@zorel/contracts"
import type { ChatStatus } from "@zorel/contracts/events"
import { awaited, closedSince, doneInDays, draftDefaults, groupTasks, isPlanned, isYourTurn, newTaskOf, suggestionExpiry, suggestionLive, TITLE_MAX, taskState } from "./tasks"

const task = (id: string, over: Partial<Task> = {}): Task => ({
  id,
  chatId: "c1",
  taskChatId: `t-${id}`,
  agentId: "a1",
  byAgentId: null,
  title: id,
  closed: null,
  outcome: null,
  projectId: null,
  chatTitle: "Chat",
  createdAt: 1,
  updatedAt: 1,
  closedAt: null,
  ...over
})
const status = (chatId: string, state: ChatStatus["state"], over: Partial<ChatStatus> = {}): ChatStatus => ({ chatId, state, agentId: null, label: "", unread: false, updatedAt: 1, ...over })

const wait = (chatId: string, why = "Test suite"): Wait => ({ id: "w1", chatId, agentId: "a1", command: "bun test", why, until: null, state: "running", exitCode: null, startedAt: 1, endedAt: null })

describe("tasks", () => {
  test("Sua vez is open with outcome done", () => {
    expect(isYourTurn(task("x", { outcome: "done" }))).toBe(true)
    expect(isYourTurn(task("x", { outcome: "done", closed: "done" }))).toBe(false)
  })
  test("live state by priority", () => {
    const none = new Set<string>()
    expect(taskState(task("x", { outcome: "done" }), {}, new Set(["t-x"]))).toBe("needsYou")
    expect(taskState(task("x", { outcome: "blocked" }), {}, none)).toBe("blocked")
    expect(taskState(task("x", { outcome: "done" }), { "t-x": status("t-x", "running") }, none)).toBe("yourTurn")
    expect(taskState(task("x"), { "t-x": status("t-x", "running") }, none)).toBe("working")
    expect(taskState(task("x", { taskChatId: null }), { c1: status("c1", "waiting") }, none)).toBe("needsYou")
    expect(taskState(task("x", { outcome: "partial" }), {}, none)).toBe("queued")
  })
  test("a command left running in the task's own chat is waited for, not queued", () => {
    const none = new Set<string>()
    const running = [wait("t-x")]
    expect(taskState(task("x"), {}, none, running)).toBe("waiting")
    expect(taskState(task("x", { outcome: "partial" }), { "t-x": status("t-x", "idle") }, none, running)).toBe("waiting")
    expect(groupTasks([task("x"), task("q")], {}, none, running).map((g) => g.state)).toEqual(["waiting", "queued"])
    expect(awaited(task("x"), {}, running)).toEqual({ why: "test suite" })
    expect(awaited(task("x"), {}, [wait("t-x", "E2E")])).toEqual({ why: "E2E" })
  })
  test("a time is waited for as a command is, and says until when; an older server says nothing of times", () => {
    expect(taskState(task("x"), {}, new Set(), [{ ...wait("t-x"), command: "", until: 5 }])).toBe("waiting")
    expect(awaited(task("x"), {}, [{ ...wait("t-x"), command: "", until: 5 }])).toEqual({ until: 5 })
    const { until: _, ...old } = wait("t-x")
    expect(awaited(task("x"), {}, [old as Wait])).toEqual({ why: "test suite" })
  })
  test("needs you, blocked, your turn and working win over a wait", () => {
    const none = new Set<string>()
    const running = [wait("t-x")]
    expect(taskState(task("x"), {}, new Set(["t-x"]), running)).toBe("needsYou")
    expect(taskState(task("x", { outcome: "blocked" }), {}, none, running)).toBe("blocked")
    expect(taskState(task("x", { outcome: "done" }), {}, none, running)).toBe("yourTurn")
    expect(taskState(task("x"), { "t-x": status("t-x", "running") }, none, running)).toBe("working")
  })
  test("one whose last reply failed is blocked, not in line; in a shared chat only by its own agent", () => {
    const none = new Set<string>()
    expect(taskState(task("x"), { "t-x": status("t-x", "failed") }, none)).toBe("blocked")
    const shared = task("x", { taskChatId: null })
    expect(taskState(shared, { c1: status("c1", "failed", { agentId: "a1" }) }, none)).toBe("blocked")
    expect(taskState(shared, { c1: status("c1", "failed", { agentId: "a2" }) }, none)).toBe("queued")
  })
  test("a wait in another chat changes nothing", () => {
    const none = new Set<string>()
    expect(taskState(task("x"), {}, none, [wait("t-y"), wait("c1")])).toBe("queued")
    expect(taskState(task("x", { taskChatId: null }), {}, none, [wait("c1")])).toBe("queued")
  })
  test("a teammate its agent waits for is named before a command", () => {
    const statuses = { "t-x": status("t-x", "idle", { waits: [{ agentId: "a1", on: ["a2"], taskChatId: null }] }) }
    expect(taskState(task("x"), statuses, new Set())).toBe("waiting")
    expect(awaited(task("x"), statuses, [wait("t-x")])).toEqual({ mates: ["a2"] })
    expect(taskState(task("x", { agentId: "a3" }), statuses, new Set())).toBe("queued")
  })
  test("groups follow the list's order", () => {
    const groups = groupTasks([task("q"), task("d", { outcome: "done" }), task("b", { outcome: "blocked" })], {}, new Set())
    expect(groups.map((g) => g.state)).toEqual(["yourTurn", "blocked", "queued"])
  })
})

describe("closed tasks by day", () => {
  const now = new Date(2026, 10, 25, 15).getTime()
  const at = (d: number) => new Date(2026, 10, d, 9).getTime()
  test("since a moment keeps the ones closed at or after it", () => {
    const list = [task("a", { closed: "done", closedAt: at(25) }), task("b", { closed: "done", closedAt: at(24) }), task("c")]
    expect(closedSince(list, new Date(2026, 10, 25).getTime()).map((t) => t.id)).toEqual(["a"])
  })
  test("the last days' done ones, today included, dropped ones left out", () => {
    const list = [task("a", { closed: "done", closedAt: at(19) }), task("b", { closed: "done", closedAt: at(18) }), task("c", { closed: "dropped", closedAt: at(25) })]
    expect(doneInDays(list, 7, now).map((t) => t.id)).toEqual(["a"])
  })
  test("a planned task is open with no chat of its own", () => {
    expect(isPlanned(task("x", { taskChatId: null }))).toBe(true)
    expect(isPlanned(task("x"))).toBe(false)
    expect(isPlanned(task("x", { taskChatId: null, closed: "done" }))).toBe(false)
  })
  test("draft defaults: the agent used last, the channel it was opened from", () => {
    const chats = [{ id: "c1" }, { id: "c2" }]
    expect(draftDefaults([{ id: "a2" }, { id: "a1" }], chats, "c2")).toMatchObject({ agentId: "a2", chatId: "c2", start: true })
    expect(draftDefaults([], chats, "gone")).toMatchObject({ agentId: undefined, chatId: "c1" })
    expect(draftDefaults([], [], undefined).chatId).toBeUndefined()
  })
  test("newTaskOf validates and trims", () => {
    const ok = { title: "  Ship it ", detail: "  ", agentId: "a1", chatId: "c1", start: false }
    expect(newTaskOf(ok)).toEqual({ title: "Ship it", agentId: "a1", chatId: "c1", start: false })
    expect(newTaskOf({ ...ok, detail: " why " })?.detail).toBe("why")
    expect(newTaskOf({ ...ok, title: "   " })).toBeUndefined()
    expect(newTaskOf({ ...ok, title: "x".repeat(TITLE_MAX + 1) })).toBeUndefined()
    expect(newTaskOf({ ...ok, agentId: undefined })).toBeUndefined()
    expect(newTaskOf({ ...ok, chatId: undefined })).toBeUndefined()
  })
})

describe("suggestion expiry", () => {
  const now = 1_000_000
  const until = (at: number) => `until ${at}`
  const soon = (m: number) => `soon ${m}`
  test("hidden once expiresAt has passed, kept without one", () => {
    expect(suggestionLive({}, now)).toBe(true)
    expect(suggestionLive({ expiresAt: null }, now)).toBe(true)
    expect(suggestionLive({ expiresAt: now + 1 }, now)).toBe(true)
    expect(suggestionLive({ expiresAt: now }, now)).toBe(false)
  })
  test("minutes under an hour, clock time after", () => {
    expect(suggestionExpiry({ expiresAt: now + 5 * 60_000 }, now, until, soon)).toBe("soon 5")
    expect(suggestionExpiry({ expiresAt: now + 90 * 60_000 }, now, until, soon)).toBe(`until ${now + 90 * 60_000}`)
    expect(suggestionExpiry({}, now, until, soon)).toBeNull()
  })
})
