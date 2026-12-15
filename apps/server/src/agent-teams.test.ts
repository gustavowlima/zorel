import { expect, test } from "bun:test"
import { type Agent, DEFAULT_PERMISSIONS } from "@zorel/contracts"
import { activeMembers, crewOf, handleClash, invalidMembers, teamHandle, teamsIn } from "./agent-teams.ts"

const agent = (over: Partial<Agent>): Agent => ({
  id: "a1", name: "Tester", title: "", description: "", instructions: "x", model: "claude-cli/sonnet",
  accountId: null, effort: null, failover: [], access: "workspace", permissions: DEFAULT_PERMISSIONS, archivedAt: null, tokenBudget: null, budgetPeriod: "month", replyTokens: null, memory: "ask", knowledge: "read", createdAt: 0, ...over
})
const team = (id: string, name: string, projectId: string | null) => ({ id, name, projectId })

test("a team's handle comes from its name, like an agent's", () => {
  expect(teamHandle("Review Crew")).toBe("review-crew")
  expect(teamHandle("Équipe Front")).toBe("equipe-front")
})

test("handleClash: an agent or a team the same chats see already answers to it", () => {
  const reach = { agents: [agent({ id: "g", name: "Frontend" })], teams: [team("t1", "Ops", "p1")] }
  expect(handleClash("frontend", { projectId: "p1" }, reach)).toContain("agent Frontend") // agents belong to the workspace (spec 041)
  expect(handleClash("frontend", {}, reach)).toContain("agent Frontend")
  expect(handleClash("ops", { projectId: "p1" }, reach)).toContain("team Ops")
  expect(handleClash("ops", { projectId: "p1", id: "t1" }, reach)).toBeUndefined() // renaming itself
  expect(handleClash("ops", { projectId: "p3" }, reach)).toBeUndefined()
  expect(handleClash("", { projectId: null }, reach)).toBeDefined()
  // The hidden Installer is never called by handle, so it takes none.
  expect(handleClash("installer", { projectId: null }, { agents: [agent({ name: "Installer", builtin: "installer" })], teams: [] })).toBeUndefined()
})

test("invalidMembers: any teammate fits any team; never the Installer", () => {
  const agents = [agent({ id: "g" }), agent({ id: "h" }), agent({ id: "b", builtin: "installer" })]
  expect(invalidMembers(["g", "h"], agents)).toBeUndefined()
  expect(invalidMembers(["b"], agents)).toContain("can't be in a team")
  expect(invalidMembers(["gone"], agents)).toContain("no longer exists")
  expect(invalidMembers(Array.from({ length: 21 }, () => "g"), agents)).toContain("at most 20")
})

test("activeMembers keeps the team's order and skips archived or missing agents", () => {
  const agents = [agent({ id: "a" }), agent({ id: "b", archivedAt: 1 }), agent({ id: "c" })]
  expect(activeMembers({ agentIds: ["c", "b", "gone", "a"] }, agents).map((a) => a.id)).toEqual(["c", "a"])
})

test("teamsIn: the project's teams and the global ones", () => {
  expect(teamsIn([team("1", "A", null), team("2", "B", "p1"), team("3", "C", "p2")], "p1").map((t) => t.id)).toEqual(["1", "2"])
})

test("crewOf (spec 041): the agents a project adds, then its teams' members, once each", () => {
  const teams = [{ id: "t1", projectId: "p1", agentIds: ["b", "a"] }, { id: "t2", projectId: null, agentIds: ["c"] }, { id: "t3", projectId: "p2", agentIds: ["d"] }]
  expect(crewOf({ id: "p1", agentIds: ["a"], teamIds: [] }, teams)).toEqual(["a", "b"])
  expect(crewOf({ id: "p1", agentIds: [], teamIds: ["t2"] }, teams)).toEqual(["b", "a", "c"])
  expect(crewOf({ id: "p3", agentIds: [], teamIds: [] }, teams)).toEqual([])
})
