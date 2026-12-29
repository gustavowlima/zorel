import { expect, test } from "vitest"
import { agent as makeAgent, chat, project } from "../../shell/test-support"
import type { Agent, Team } from "../../shell/types"
import { joining, membersOf, nobody } from "./scope"

const agent = (id: string, name: string, over: Partial<Agent> = {}) => makeAgent(id, name, { model: `m-${id}`, ...over })
const lists = {
  agents: [agent("a", "Atlas"), agent("b", "Vera"), agent("own", "Own")],
  teams: [] as Team[],
  chats: [chat("c", "c", { agentIds: ["b"] })],
  projects: [{ ...project("p", "p"), agentIds: ["own"] }] // its crew (spec 041)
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

test("explicit recipients retain their order and never fall back to another agent", () => {
  expect(joining(lists, null, "b,a", "hi").members).toEqual(["b", "a"])
  for (const chosen of ["gone", "a,gone", "b,b"]) {
    expect(nobody(lists, null, chosen, "@atlas hi")).toBe(true)
  }
  expect(nobody(lists, "p", "a", "hi")).toBe(true)
})
