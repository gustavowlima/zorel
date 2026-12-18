import { expect, test } from "vitest"
import { agent as makeAgent, chat as makeChat } from "../../shell/test-support"
import type { Statuses } from "../../shell/types"
import { askFirst, resumable, upcomingMeeting } from "./resume"

const chat = (id: string, at: number, over = {}) => makeChat(id, id, { createdAt: at, ...over })

test("resumable skips running, waiting and sub-chats, newest first, capped", () => {
  const statuses = new Map([["b", { state: "running" }], ["c", { state: "waiting" }]]) as unknown as Statuses
  const chats = [chat("a", 1), chat("b", 5), chat("c", 6), chat("d", 3), chat("e", 4, { parentId: "a" }), chat("f", 2), chat("g", 0)]
  expect(resumable(chats, statuses, 3).map((c) => c.id)).toEqual(["d", "f", "a"])
})

test("askFirst puts the agents with the latest chats first", () => {
  const agents = [makeAgent("x", "x", {}), makeAgent("y", "y", {}), makeAgent("z", "z", {})]
  const chats = [chat("1", 1, { agentIds: ["y"] }), chat("2", 9, { agentIds: ["z"] })]
  expect(askFirst(agents, chats, 2).map((a) => a.id)).toEqual(["z", "y"])
})

test("upcomingMeeting is the next meeting that has not started, within two days", () => {
  const day = 86_400_000
  const items = [{ kind: "routine", start: 10 }, { kind: "meeting", start: 5 }, { kind: "meeting", start: 100 }, { kind: "meeting", start: 3 * day }, { kind: "meeting", start: 50 }]
  expect(upcomingMeeting(items, 20)?.start).toBe(50)
  expect(upcomingMeeting(items, 200)).toBeUndefined()
})
