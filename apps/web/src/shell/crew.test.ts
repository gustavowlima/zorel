import { expect, test } from "vitest"
import { callable, defaultAnswer, lastUsed, modelFor, projectCrew } from "./crew"
import type { Agent, Chat, Team } from "./types"

const agent = (id: string, over: Partial<Agent> = {}) => ({ id, name: id, model: `m-${id}`, projectId: null, archivedAt: null, ...over }) as unknown as Agent
const chat = (id: string, agentIds: string[], at: number) => ({ id, agentIds, createdAt: at, lastAt: null }) as unknown as Chat

test("only teammates of this place can be called", () => {
  const agents = [agent("a"), agent("zorel", { builtin: "zorel" }), agent("old", { archivedAt: 1 }), agent("mine", { projectId: "p" }), agent("theirs", { projectId: "q" })]
  expect(callable(agents, "p").map((a) => a.id)).toEqual(["a", "mine"])
  expect(callable(agents, null).map((a) => a.id)).toEqual(["a"])
})

test("a project's crew: its own agents, the ones it adds, its teams' members, once each", () => {
  const agents = [agent("own", { projectId: "p" }), agent("g1"), agent("g2"), agent("other", { projectId: "q" })]
  const teams = [{ projectId: "p", agentIds: ["g2", "own", "other"] }] as unknown as Team[]
  expect(projectCrew("p", ["g1", "other"], agents, teams)).toEqual(["own", "g1", "g2"])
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
  expect(modelFor(agents, ["b"], null)).toBe("m-b")
  expect(modelFor(agents, [], null)).toBe("m-a")
  expect(modelFor([], [], null)).toBeUndefined()
})

import { handleOf, mentions, toJoin } from "./crew"

test("handles drop accents and join words", () => {
  expect(handleOf("Atlas")).toBe("atlas")
  expect(handleOf("Revisão de Código!")).toBe("revisao-de-codigo")
})

test("a message names who it calls, not inside code and not in an e-mail", () => {
  expect(mentions("hi @atlas and @Rex-2, mail a@b.com, `@no` ```\n@code\n```")).toEqual(["atlas", "Rex-2"])
})

test("who a message names joins the chat once, with a team's members", () => {
  const agents = [agent("a", { name: "Atlas" }), agent("b", { name: "Vera" }), agent("c", { name: "Rex" })]
  const teams = [{ name: "Crew", agentIds: ["b", "c", "gone"] }] as unknown as Team[]
  expect(toJoin("@atlas @crew @atlas", ["c"], agents, teams)).toEqual(["a", "b"])
  expect(toJoin("no one", [], agents, teams)).toEqual([])
})
