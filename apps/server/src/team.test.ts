import { expect, test } from "bun:test"
import { type Agent, DEFAULT_PERMISSIONS } from "@zorel/contracts"
import { createInput, createInputs, effectiveAccess, findAgent, learningOf, narrower, staleWrite, updateInput, visibleTo, withheldTools, withOverride } from "./team"

const agent = (over: Partial<Agent>): Agent => ({
  id: "a1", name: "Code Reviewer", title: "", description: "", instructions: "x", model: "claude-cli/claude-sonnet-5-5",
  accountId: null, effort: null, failover: [], access: "workspace", permissions: DEFAULT_PERMISSIONS, archivedAt: null, tokenBudget: null, budgetPeriod: "month", replyTokens: null, memory: "ask", knowledge: "read", createdAt: 0, ...over
})
const caller = { model: "codex-cli/default", effort: "high" as const, access: "workspace" as const }

test("effectiveAccess: the agent's own level, whatever chat it is in; \"this computer\" is Full", () => {
  expect(effectiveAccess(agent({ access: "ask" }))).toBe("ask")
  expect(effectiveAccess(agent({ access: "full" }))).toBe("full")
  expect(effectiveAccess(undefined)).toBe("workspace") // a chat with no agent
  // "This computer" (no sandbox) is Full access, and it stays Full whatever the agent's own level says.
  const host = { ...agent({ access: "ask" }), permissions: { computer: "host" } }
  expect(effectiveAccess(host)).toBe("full")
})

test("narrower keeps the smaller access", () => {
  expect(narrower("full", "workspace")).toBe("workspace")
  expect(narrower("ask", "full")).toBe("ask")
})

test("a new agent gets the caller's model and at most its access", () => {
  const a = createInput({ name: " Tester ", instructions: "Write tests", access: "full" }, caller)
  expect(a).toMatchObject({ name: "Tester", model: "codex-cli/default", effort: "high", access: "workspace" })
  expect(a).not.toHaveProperty("projectId") // agents have no scope (spec 041)
  expect(createInput({ name: "G", instructions: "i", model: "claude-cli/claude-opus-5-5" }, caller)).toMatchObject({ effort: null })
  expect(() => createInput({ name: "", instructions: "i" }, caller)).toThrow("name")
  expect(() => createInput({ name: "n", instructions: "i", model: "nope/x" }, caller)).toThrow("Unknown model")
  expect(() => createInput({ name: "n", instructions: "i", access: "root" }, caller)).toThrow("access")
})

test("an update only narrows access and keeps only real changes", () => {
  const t = agent({ access: "workspace" })
  expect(() => updateInput({ access: "full" }, t, "full")).toThrow("Only the user")
  expect(updateInput({ access: "ask", title: "QA" }, t, "workspace")).toEqual({ access: "ask", title: "QA" })
  expect(() => updateInput({ name: "Code Reviewer" }, t, "full")).toThrow("Nothing to change")
})

test("agents are found by id or @handle among the visible ones", () => {
  const all = [agent({}), agent({ id: "a2", name: "Other" })]
  expect(visibleTo(all, ["a1"]).map((a) => a.id)).toEqual(["a1"]) // only those placed in the chat or its project
  expect(visibleTo(all, [])).toEqual([])
  expect(findAgent(all, "@code-reviewer")?.id).toBe("a1")
  expect(findAgent(all, "a2")?.id).toBe("a2")
  expect(findAgent(all, "@missing")).toBeUndefined()
})

test("a team: up to 8 profiles, each checked, names distinct", () => {
  const team = createInputs({ agents: [{ name: "Lead", instructions: "Plan" }, { name: "Dev", instructions: "Build", access: "full" }] }, caller)
  expect(team.map((a) => [a.name, a.access])).toEqual([["Lead", "workspace"], ["Dev", "workspace"]])
  expect(createInputs({ name: "Solo", instructions: "x" }, caller)).toHaveLength(1)
  expect(() => createInputs({ agents: [{ name: "A", instructions: "x" }, { name: "a", instructions: "y" }] }, caller)).toThrow("own name")
  expect(() => createInputs({ agents: [{ name: "A", instructions: "x" }, { name: "B" }] }, caller)).toThrow("Agent 2")
  expect(() => createInputs({ agents: Array.from({ length: 9 }, (_, i) => ({ name: `A${i}`, instructions: "x" })) }, caller)).toThrow("At most 8")
})

test("a proposal carries its powers: web, browser, connectors by name (others none), and the reason", () => {
  const servers = [{ id: "s1", name: "GitHub" }, { id: "s2", name: "Notion" }]
  const caller = { model: "claude-cli/sonnet", effort: null, access: "workspace" as const }
  const input = createInput({ name: "Rev", instructions: "x", web: false, connectors: [{ name: "github", level: "read" }], reason: "PRs pile up" }, caller, servers)
  expect(input.permissions).toEqual({ web: false, browser: false, grants: { s1: "read", s2: "none" }, always: [] })
  expect(input.notes).toEqual({ reason: "PRs pile up", connectors: "GitHub (read)" })
  expect(() => createInput({ name: "Rev", instructions: "x", connectors: [{ name: "Jira" }] }, caller, servers)).toThrow('No connector "Jira"')
  const accounts = [{ id: "s1", name: "GitHub · Home" }, { id: "s2", name: "GitHub · Work" }]
  expect(() => createInputs({ name: "Rev", instructions: "x", connectors: [{ name: "GitHub" }] }, caller, accounts)).toThrow("Name one: GitHub · Home, GitHub · Work.")
  expect(createInputs({ name: "Rev", instructions: "x", connectors: [{ name: "github work" }] }, caller, accounts)[0]!.permissions.grants).toEqual({ s1: "none", s2: "read" })
  // Nothing about connectors: it follows each server's own mode.
  expect(createInput({ name: "Rev", instructions: "x" }, caller, servers).permissions.grants).toEqual({})
})

test("learning: a chat learns unless one of its agents doesn't; no agent learns", () => {
  const m = (memory: "auto" | "ask" | "read") => ({ memory })
  expect(learningOf([])).toBe("learn")
  expect(learningOf([m("auto"), m("ask")])).toBe("learn")
  expect(learningOf([m("ask"), m("read")])).toBe("read")
})

test("withheld tools: memory read keeps remembering and skill proposals away; pages read keeps writing away; none keeps every page tool away", () => {
  expect([...withheldTools(undefined)]).toEqual([])
  expect([...withheldTools({ memory: "ask", knowledge: "write" })]).toEqual([])
  expect([...withheldTools({ memory: "ask", knowledge: "read" })]).toEqual(["zorel_knowledge_write"])
  expect([...withheldTools({ memory: "read", knowledge: "write" })]).toEqual(["zorel_propose_skill", "zorel_remember"])
  expect([...withheldTools({ memory: "read", knowledge: "read" })].sort()).toEqual(["zorel_knowledge_write", "zorel_propose_skill", "zorel_remember"])
  expect([...withheldTools({ memory: "ask", knowledge: "none" })].sort()).toEqual(["zorel_knowledge_read", "zorel_knowledge_search", "zorel_knowledge_write"])
})

test("an agent can't change what it learns or sees: those are the user's to set", () => {
  const changes = updateInput({ memory: "auto", knowledge: "read", title: "Lead" }, agent({ memory: "read", knowledge: "none" }), "workspace")
  expect(JSON.stringify(changes)).not.toContain("memory")
  expect(JSON.stringify(changes)).not.toContain("knowledge")
})

test("a page is changed only after reading it, and only if nobody changed it since", () => {
  const page = { id: "p1", updatedAt: 100 }
  expect(staleWrite(new Map(), page)).toContain("Read the page first")
  expect(staleWrite(new Map([["p1", 90]]), page)).toContain("changed since you read it")
  expect(staleWrite(new Map([["p1", 100]]), page)).toBeUndefined()
})

test("withOverride: what the person set replaces what was proposed, nothing else", () => {
  const [proposed] = createInputs({ name: "Dev", instructions: "Build.", access: "ask" }, { model: "claude-cli/sonnet", effort: null, access: "workspace" })
  expect(withOverride(proposed!, undefined)).toBe(proposed!)
  const set = withOverride(proposed!, { name: "Rita", instructions: "Review it.", model: "codex-cli/gpt-5", access: "full", permissions: { ...DEFAULT_PERMISSIONS, browser: true } })
  expect([set.model, set.access, set.permissions.browser, set.name, set.instructions, set.effort, set.title]).toEqual(["codex-cli/gpt-5", "full", true, "Rita", "Review it.", proposed!.effort, proposed!.title])
})
