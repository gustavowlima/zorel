import { setLocale } from "@zorel/i18n"
import { expect, test } from "vitest"
import type { Agent, Approval, Chat, Task } from "../../shell/types"
import { history, startOfDay } from "./history"

setLocale("en")
const now = new Date(2026, 10, 30, 15, 0).getTime()
const today = startOfDay(now)
const agents = [{ id: "a", name: "Ana" }] as unknown as Agent[]
const chats = [{ id: "c1", title: "Plan" }] as unknown as Chat[]
const task = (id: string, closedAt: number | null, closed: string | null = "done") =>
  ({ id, title: `Task ${id}`, agentId: "a", closed, closedAt, chatId: "c1", taskChatId: `tc-${id}`, chatTitle: "Plan" }) as unknown as Task
const expired = (id: string, expiresAt: number) => ({ id, agentId: "a", chatId: "c1", expiresAt, summary: "Read note", tool: "Read", proposal: null }) as unknown as Approval

test("only today's closed tasks and expired requests, newest first", () => {
  const past = history([task("old", today - 1), task("t1", today + 1000), task("open", null)], [expired("e1", today + 5000), expired("e0", today - 5)], agents, chats, now)
  expect(past.map((p) => p.key)).toEqual(["past-expired-e1", "past-task-t1"])
})

test("each line says what happened, where, and opens the chat that did the work", () => {
  const [dropped, done] = history([task("d", today + 2, "dropped"), task("t", today + 1)], [], agents, chats, now)
  expect(dropped?.title).toBe("Task d was dropped")
  expect(done?.title).toBe("Ana finished Task t")
  expect(done?.meta).toBe("# Plan")
  expect(done?.chatId).toBe("tc-t")
  const [lapsed] = history([], [expired("e", today + 1)], agents, chats, now)
  expect(lapsed?.title).toBe("Ana's request expired")
  expect(lapsed?.meta).toBe("# Plan · Read note")
})
