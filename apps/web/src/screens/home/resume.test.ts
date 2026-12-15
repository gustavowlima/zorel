import { expect, test } from "vitest"
import { agent as makeAgent, chat as makeChat } from "../../shell/test-support"
import type { Statuses } from "../../shell/types"
import { askFirst, resumable } from "./resume"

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
