import { expect, test } from "vitest"
import type { Agent, Chat, Project, Team } from "../../shell/types"
import { joining, membersOf, nobody } from "./scope"

const agent = (id: string, name: string, over: Partial<Agent> = {}) => ({ id, name, model: `m-${id}`, projectId: null, archivedAt: null, ...over }) as unknown as Agent
const lists = {
  agents: [agent("a", "Atlas"), agent("b", "Vera"), agent("own", "Own", { projectId: "p" })],
  teams: [] as Team[],
  chats: [{ id: "c", agentIds: ["b"], createdAt: 1, lastAt: null }] as unknown as Chat[],
  projects: [{ id: "p", agentIds: [] }] as unknown as Project[]
}

test("outside a project the agent used last answers, unless one was picked", () => {
  expect(membersOf(lists, null, null).map((a) => a.id)).toEqual(["b"])
  expect(membersOf(lists, null, "a").map((a) => a.id)).toEqual(["a"])
})

test("inside a project its crew answers", () => {
  expect(membersOf(lists, "p", null).map((a) => a.id)).toEqual(["own"])
})

test("a message names who joins, and nobody with no agent at all", () => {
  expect(joining(lists, null, null, "hi @atlas")).toEqual({ members: ["b"], named: ["a"] })
  expect(nobody({ ...lists, agents: [], chats: [] }, null, null, "hello")).toBe(true)
  expect(nobody(lists, null, null, "hello")).toBe(false)
})
