import { describe, expect, test } from "bun:test"
import type { Task } from "@zorel/contracts"
import type { ChatStatus } from "@zorel/contracts/events"
import { closedSince, doneInDays, groupTasks, isYourTurn, taskState } from "./tasks.ts"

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
})
