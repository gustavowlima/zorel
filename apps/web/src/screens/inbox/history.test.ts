import { setLocale } from "@zorel/i18n"
import { expect, test } from "vitest"
import { agent, approval, chat, task as makeTask } from "../../shell/test-support"
import { history, startOfDay } from "./history"

setLocale("en")
const now = new Date(2026, 10, 30, 15, 0).getTime()
const today = startOfDay(now)
const agents = [agent("a", "Ana")]
const chats = [chat("c1", "Plan")]
const task = (id: string, closedAt: number | null, closed: string | null = "done") =>
  makeTask(id, { agentId: "a", closed, closedAt, taskChatId: `tc-${id}` })
const expired = (id: string, expiresAt: number) => approval(id, { agentId: "a", expiresAt, summary: "Read note", tool: "Read" })

test("the last week's closed tasks and expired requests, newest first", () => {
  const past = history([task("old", today - 6 * 86_400_000 - 1), task("t1", today + 1000), task("open", null)], [expired("e1", today + 5000), expired("e0", today - 7 * 86_400_000)], [], agents, chats, now)
  expect(past.map((p) => p.key)).toEqual(["past-expired-e1", "past-task-t1"])
})

test("each line says what happened, where, and opens the chat that did the work", () => {
  const [dropped, done] = history([task("d", today + 2, "dropped"), task("t", today + 1)], [], [], agents, chats, now)
  expect(dropped?.title).toBe("Task d was dropped")
  expect(done?.title).toBe("Ana finished Task t")
  expect(done?.meta).toBe("# Plan")
  expect(done?.chatId).toBe("tc-t")
  const [lapsed] = history([], [expired("e", today + 1)], [], agents, chats, now)
  expect(lapsed?.title).toBe("Ana's request expired")
  expect(lapsed?.meta).toBe("# Plan · Read note")
})

test("the diary: what stopped, the next try, and what waits for the person", () => {
  const line = (over: object) => history([], [], [{ id: "d", at: today + 1, kind: "work.failed", chatId: "c1", agentId: "a", reason: "network", next: null, needsYou: false, ...over }], agents, chats, now)[0]
  expect(line({ next: new Date(2026, 10, 30, 15, 5).getTime() })?.title).toMatch(/^Ana couldn’t answer: no connection to the provider\. Next try: 0?3:05/)
  expect(line({})?.title).toBe("Ana couldn’t answer: no connection to the provider")
  expect(line({ reason: "auth", needsYou: true })).toMatchObject({ title: "Ana stopped and needs you: the account needs to sign in again", needsYou: true, meta: "# Plan", chatId: "c1" })
  expect(line({ kind: "work.again" })?.title).toBe("Zorel called Ana again")
  expect(line({ kind: "work.stopped", reason: "stall" })?.title).toBe("The team stopped and needs you: three rounds with no progress")
  expect(line({ reason: "from a newer engine" })?.title).toBe("Ana couldn’t answer: the model failed")
  expect(line({ kind: "work.new" })).toBeUndefined()
})
