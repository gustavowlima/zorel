import { expect, test } from "vitest"
import {
  blankDraft, builderModel, changedFields, directChat, draftChanged, draftPayload, exportAgentFile, fileSlug, freshTarget, gone, placesOf, toggled,
  handleOf, importAgentFile, moveItem, moveMember, notLearning, parseLimit, skillAct, teamMembers, teamReach, termsPending, toggleMember, usedBy, usedByLabel, withAgent, withoutAgent, sees
} from "./rules.ts"
import { chat as makeChat } from "../../shell/test-support"
import type { Agent, AgentTeam, Chat, ModelInfo, ProviderAccount, Project } from "./types.ts"

const agent = (id: string, over: Partial<Agent> = {}): Agent => ({
  id, name: id, title: "", description: "", instructions: "", model: "claude-cli/sonnet", accountId: null, effort: null,
  failover: [], access: "workspace", permissions: { web: true, browser: true, grants: {}, always: [] }, archivedAt: null, tokenBudget: null, budgetPeriod: "month",
  replyTokens: null, memory: "ask", knowledge: "read", createdAt: 0, ...over
})
const chat = (id: string, title: string, agentIds: string[], lastAt: number): Chat => makeChat(id, title, { agentIds, lastAt, createdAt: 0 })
const account = (id: string, provider: string, isDefault: boolean) => ({ id, provider, isDefault }) as ProviderAccount
const model = (id: string, available: boolean, kind: "subscription" | "api" = "subscription") => ({ id, provider: id.split("/")[0], kind, available, hint: "" }) as ModelInfo
const target = (m: string, accountId: string | null = null) => ({ model: m, accountId })

test("two subscriptions of one provider need the terms", () => {
  const accounts = [account("work", "claude", false), account("home", "claude", true)]
  const primary = target("claude-cli/sonnet")
  expect(termsPending(primary, [target("claude-cli/opus", "home")], accounts, false)).toBe(false) // the default one, written out
  const other = [target("claude-cli/opus", "work")]
  expect(termsPending(primary, other, accounts, false)).toBe(true)
  expect(termsPending(primary, other, accounts, true)).toBe(false)
  expect(termsPending(primary, [target("codex-cli/default")], accounts, false)).toBe(false) // another provider
})

test("a new backup is the first model no target uses, ready ones first", () => {
  const models = [model("claude-cli/sonnet", true), model("codex-cli/default", false), model("claude-cli/opus", true)]
  expect(freshTarget("claude-cli/sonnet", [], models).model).toBe("claude-cli/opus")
  expect(freshTarget("claude-cli/sonnet", [target("claude-cli/opus")], models).model).toBe("codex-cli/default")
  expect(freshTarget("claude-cli/sonnet", [target("claude-cli/opus"), target("codex-cli/default")], models).model).toBe("claude-cli/sonnet")
})

test("Chat with continues the latest one-to-one chat that is not a task or routine", () => {
  const a = agent("a1", { name: "Atlas" })
  const chats = [chat("task", "Atlas: review", ["a1"], 9), chat("routine", "Daily (routine)", ["a1"], 8), chat("team", "Plans", ["a1", "a2"], 7), chat("mine", "Ideas", ["a1"], 5), chat("older", "Old", ["a1"], 1)]
  expect(directChat(chats, a)?.id).toBe("mine")
  expect(directChat(chats.slice(0, 3), a)).toBeUndefined()
})

test("a version lists only the fields that changed", () => {
  const now = { name: "Atlas", title: "Lead", model: "claude-cli/opus" }
  const before = { name: "Atlas", title: "Dev", model: "claude-cli/sonnet" }
  expect(changedFields(now, before, ["name", "title", "model", "access"])).toEqual(["title", "model"])
  expect(changedFields(now, now, ["name", "title"])).toEqual([])
})

test("members move and toggle without losing the order", () => {
  const ids = ["a", "b", "c"]
  expect(toggleMember(ids, "d", true)).toEqual(["a", "b", "c", "d"])
  expect(toggleMember(ids, "b", false)).toEqual(["a", "c"])
  expect(moveMember(ids, 2, true)).toEqual(["a", "c", "b"])
  expect(moveMember(ids, 0, true)).toBeUndefined()
  expect(moveMember(ids, 2, false)).toBeUndefined()
  expect(moveItem(ids, 0, 2)).toEqual(["b", "c", "a"])
  expect(moveItem(ids, 1, 1)).toEqual(ids)
})

test("a team holds any teammate (spec 041), in its order", () => {
  const agents = [agent("g"), agent("h"), agent("z", { builtin: "installer" }), agent("old", { archivedAt: 1 })]
  expect(teamReach(agents).map((a) => a.id)).toEqual(["g", "h"])
  expect(teamMembers({ agentIds: ["h", "x", "g"] }, teamReach(agents))).toEqual(["h", "g"])
})

test("a skill reads as everyone, nobody or its agents", () => {
  const team = [agent("a1", { name: "Atlas" })]
  expect(usedBy([], team)).toEqual({ kind: "all" })
  expect(usedBy(["gone"], team)).toEqual({ kind: "none" })
  expect(usedBy(["a1"], team)).toEqual({ kind: "some", names: ["Atlas"] })
  expect(gone(["a1", "gone"], team)).toEqual(["gone"])
})

test("a chat learns only when every agent in it does", () => {
  const team = [agent("a"), agent("b", { memory: "read" }), agent("c")]
  const chats = [chat("x", "", ["a", "b"], 0), chat("y", "", ["c"], 0)]
  expect(notLearning("a", team, chats)?.id).toBe("b")
  expect(notLearning("c", team, chats)).toBeUndefined()
  expect(notLearning("b", team, chats)).toBeUndefined()
})

test("a skill is used and stopped one agent at a time", () => {
  const team = [agent("a"), agent("b"), agent("c")]
  expect(sees([], "a") && sees(["a"], "a") && !sees(["a"], "b")).toBe(true)
  expect(withAgent(["a", "gone"], "b", team)).toEqual(["a", "b"])
  expect(withAgent(["a"], "a", team)).toEqual(["a"])
  expect(withoutAgent(["a", "b"], "a", team)).toEqual(["b"])
  expect(withoutAgent(["a"], "a", team)).toBeUndefined()
  expect(withoutAgent([], "a", team)).toEqual(["b", "c"])
  expect(skillAct("b", ["a"], team)).toEqual({ kind: "use", agents: ["a", "b"] })
  expect(skillAct("a", ["a"], team)).toEqual({ kind: "edit" })
  expect(skillAct("a", ["a", "b"], team)).toEqual({ kind: "stop", agents: ["b"] })
})

test("handles drop accents and join words", () => {
  expect(handleOf("Atlas")).toBe("atlas")
  expect(handleOf("Revisão de Código!")).toBe("revisao-de-codigo")
})

test("an export carries the profile and no account, and imports as a create payload", () => {
  const a = agent("a1", { name: "Mira", effort: "high", access: "full", memory: "read", knowledge: "none", accountId: "acc", failover: [{ model: "codex/gpt", accountId: "acc-1" }] })
  const file = exportAgentFile(a) as Record<string, unknown>
  expect(file.kind).toBe("zorel.agent")
  expect(file.failover).toEqual([{ model: "codex/gpt", accountId: null }])
  expect("accountId" in file || "id" in file).toBe(false)
  const imported = importAgentFile(JSON.stringify(file))
  expect(imported.ok && imported.payload).toMatchObject({ name: "Mira", access: "full", memory: "read", effort: "high" })
  expect(imported.ok && "projectId" in imported.payload).toBe(false) // no scope (spec 041)
})

test("the older kind imports, other kinds are not agents and a choice not held takes the default", () => {
  expect(importAgentFile(JSON.stringify({ kind: "zero.agent", name: "Old" }))).toMatchObject({ ok: true, payload: { name: "Old" } })
  expect(importAgentFile(JSON.stringify({ kind: "zorel.workspace" }))).toEqual({ ok: false, refusal: "not-an-agent" })
  expect(importAgentFile("[1, 2]")).toEqual({ ok: false, refusal: "not-an-agent" })
  expect(importAgentFile("{not json")).toEqual({ ok: false, refusal: "unreadable" })
  expect(importAgentFile(JSON.stringify({ kind: "zorel.agent", access: "root", effort: "ultra" }))).toMatchObject({
    ok: true, payload: { access: "workspace", effort: null, memory: "ask", knowledge: "read", name: "", failover: [] }
  })
  expect(fileSlug("Revisão Já!")).toBe("revis-o-j")
  expect(fileSlug("???")).toBe("agent")
})

test("the Builder prefers Sonnet, then Codex, then any subscription", () => {
  expect(builderModel([model("codex-cli/default", true), model("claude-cli/sonnet", true)])).toBe("claude-cli/sonnet")
  expect(builderModel([model("openai/gpt-x", true, "api"), model("codex-cli/default", true)])).toBe("codex-cli/default")
  expect(builderModel([model("claude-cli/sonnet", false)])).toBeUndefined()
})

test("the draft: a change is told from the saved profile, Zorel sends only its model", () => {
  const saved = blankDraft(null)
  expect(draftChanged({ ...saved, teams: [] }, saved)).toBe(false)
  expect(draftChanged({ ...saved, name: "x" }, saved)).toBe(true)
  expect(draftChanged({ ...saved, teams: ["b", "a"] }, { ...saved, teams: ["a", "b"] })).toBe(false)
  expect(draftPayload({ ...saved, name: " Ana " }).name).toBe("Ana")
})

test("a typed token limit is empty (none), a whole number above zero, or invalid", () => {
  expect(parseLimit("")).toBeNull()
  expect(parseLimit(" 5000000 ")).toBe(5_000_000)
  expect([parseLimit("0"), parseLimit("-3"), parseLimit("1.5"), parseLimit("5m")]).toEqual([undefined, undefined, undefined, undefined])
})

test("where an agent works (spec 041): channels outside projects that hold it, projects whose crew holds it", () => {
  const agents = [agent("a"), agent("b")]
  const chat = (id: string, agentIds: string[], over: Partial<Chat> = {}) => ({ id, agentIds, projectId: null, parentId: null, ...over }) as Chat
  const chats = [chat("c1", ["a"]), chat("c2", ["a", "b"]), chat("task", ["a"], { parentId: "c1" }), chat("inP", ["a"], { projectId: "p1" })]
  const projects = [{ id: "p1", agentIds: ["a"] }, { id: "p2", agentIds: [] }, { id: "p3", agentIds: [] }] as unknown as Project[]
  const teams = [{ id: "t", projectId: "p3", agentIds: ["a"] }] as unknown as AgentTeam[]
  const places = placesOf("a", chats, projects, agents, teams)
  expect([places.channels.map((c) => c.id), places.projects.map((p) => p.id)]).toEqual([["c1", "c2"], ["p1", "p3"]])
  expect(placesOf("b", [], projects, agents, [])).toEqual({ channels: [], projects: [] })
  expect(toggled(["a"], "b")).toEqual(["a", "b"])
  expect(toggled(["a", "b"], "a")).toEqual(["b"])
  expect(toggled(Array.from({ length: 8 }, (_, i) => `x${i}`), "b")).toBeNull()
})

test("usedByLabel words each reach", () => {
  expect(usedByLabel({ kind: "all" })).toEqual({ key: "usedBy.all" })
  expect(usedByLabel({ kind: "none" })).toEqual({ key: "usedBy.none" })
  expect(usedByLabel({ kind: "some", names: ["Atlas"] })).toEqual({ key: "usedBy.only", vars: { name: "Atlas" } })
  expect(usedByLabel({ kind: "some", names: ["Atlas", "Bia", "Caio"] })).toEqual({ key: "usedBy.some", vars: { name: "Atlas", count: 2 } })
})
