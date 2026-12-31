import { expect, test } from "vitest"
import { callable, defaultAnswer, lastUsed, modelFor, projectCrew } from "./crew"
import { agent as makeAgent, chat as makeChat, team } from "./test-support"
import type { Agent } from "./types"

const agent = (id: string, over: Partial<Agent> = {}) => makeAgent(id, id, { model: `m-${id}`, ...over })
const chat = (id: string, agentIds: string[], at: number) => makeChat(id, id, { agentIds, createdAt: at })

test("only teammates of this place can be called", () => {
  const agents = [agent("a"), agent("zorel", { builtin: "installer" }), agent("old", { archivedAt: 1 }), agent("mine"), agent("theirs")]
  expect(callable(agents, ["mine", "zorel", "old"]).map((a) => a.id)).toEqual(["mine"]) // the place's agents (spec 041)
  expect(callable(agents, null).map((a) => a.id)).toEqual(["a", "mine", "theirs"])
})

test("a project's crew: the ones it adds, then its teams' members, once each", () => {
  const agents = [agent("g1"), agent("g2"), agent("other"), agent("old", { archivedAt: 1 })]
  const teams = [team("t", { projectId: "p", agentIds: ["g2", "g1", "old"] }), team("q", { projectId: "q", agentIds: ["other"] })]
  expect(projectCrew("p", ["g1", "gone"], agents, teams)).toEqual(["g1", "g2"])
})

test("the agent used last answers a new chat outside a project, and nobody is picked inside one", () => {
  const chats = [chat("c1", ["a"], 1), chat("c2", ["b"], 5)]
  expect(lastUsed(chats, ["a", "b"])).toBe("b")
  expect(lastUsed([], ["a", "b"])).toBe("a")
  expect(defaultAnswer(null, chats, ["a", "b"])).toBe("b")
  expect(defaultAnswer("p", chats, ["a", "b"])).toBeUndefined()
})

test("a new chat takes the first member's model, else the first callable agent's", () => {
  const agents = [agent("a"), agent("b")]
  expect(modelFor(agents, ["b"])).toBe("m-b")
  expect(modelFor(agents, [])).toBe("m-a")
  expect(modelFor([], [])).toBeUndefined()
})

import { handleOf, mentions, toJoin } from "./crew"

test("handles drop accents and join words", () => {
  expect(handleOf("Atlas")).toBe("atlas")
  expect(handleOf("Revisão de Código!")).toBe("revisao-de-codigo")
  expect(handleOf("  --Rui--  ")).toBe("rui")
})

test("a message names who it calls, not inside code and not in an e-mail", () => {
  expect(mentions("hi @atlas and @Rex-2, mail a@b.com, `@no` ```\n@code\n```")).toEqual(["atlas", "Rex-2"])
  expect(mentions("a ` left open, then @bob")).toEqual(["bob"]) // as the server reads it
})

test("who a message names joins the chat once, with a team's members", () => {
  const agents = [agent("a", { name: "Atlas" }), agent("b", { name: "Vera" }), agent("c", { name: "Rex" })]
  const teams = [team("t", { name: "Crew", agentIds: ["b", "c", "gone"] })]
  expect(toJoin("@atlas @crew @atlas", ["c"], agents, teams)).toEqual(["a", "b"])
  expect(toJoin("no one", [], agents, teams)).toEqual([])
})
