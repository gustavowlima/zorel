import { describe, expect, test } from "bun:test"
import type { Task } from "@zorel/contracts"
import type { ChatStatus } from "@zorel/contracts/events"
import { closedSince, doneInDays, draftDefaults, groupTasks, isPlanned, isYourTurn, newTaskOf, suggestionExpiry, suggestionLive, TITLE_MAX, taskState } from "./tasks.ts"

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
