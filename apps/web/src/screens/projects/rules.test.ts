import { describe, expect, it, test } from "vitest"
import { MODES, PROJECT_AGENTS_MAX, addable, address, connectorBody, envLines, folderRefusalKey, groupChats, hiddenInReadMode, liveAddedIds, parsePasted, projectCrew, statusKey, untitled, usageOf, withProjectAgent, withoutProjectAgent } from "./rules"
import type { Agent, AgentTeam, ChatStatus } from "./types"

const agent = (id: string, over: Partial<Agent> = {}): Agent =>
  ({ id, projectId: null, name: id, title: "", description: "", instructions: "", model: "claude-cli/sonnet", accountId: null, effort: null, failover: [], access: "workspace", permissions: { web: true, browser: true, grants: {}, always: [] }, archivedAt: null, monthlyTokens: null, replyTokens: null, memory: "ask", knowledge: "read", createdAt: 0, ...over }) as Agent
const team = (id: string, projectId: string | null, agentIds: string[]): AgentTeam => ({ id, projectId, name: id, handle: id, agentIds, createdAt: 0, updatedAt: 0 })

test("a project's crew is its own agents, then the ones it adds, then its teams' members, once each", () => {
  const agents = [agent("a", { projectId: "p" }), agent("b", { projectId: "p" }), agent("g"), agent("t"), agent("other", { projectId: "q" }), agent("old", { archivedAt: 1 }), agent("zorel", { builtin: "zorel" })]
  expect(projectCrew("p", [], agents, [])).toEqual(["a", "b"])
  expect(projectCrew("p", ["g", "a", "other", "old", "zorel", "gone"], agents, [team("tm", "p", ["t", "g"]), team("elsewhere", "q", ["a"])])).toEqual(["a", "b", "g", "t"])
})

test("an agent is added once, never past eight, and taken out by its id", () => {
  expect(withProjectAgent(["a", "b"], "c")).toEqual(["a", "b", "c"])
  expect(withProjectAgent(["a", "b"], "a")).toBeNull()
  const full = Array.from({ length: PROJECT_AGENTS_MAX }, (_, i) => `x${i}`)
  expect(withProjectAgent(full, "new")).toBeNull()
  expect(withoutProjectAgent(["a", "b"], "a")).toEqual(["b"])
})

test("a deleted agent's id does not take a place, and only a global teammate is addable", () => {
  const agents = [agent("g1"), agent("mine", { projectId: "p" }), agent("zorel", { builtin: "zorel" })]
  expect(liveAddedIds(["gone1", "gone2", "g1", "mine", "zorel"], agents)).toEqual(["g1"])
  expect(addable(agents[1]!)).toBe(false)
  expect(addable(agents[2]!)).toBe(false)
})

test("a chat with no title is untitled", () => {
  expect(untitled("")).toBe(true)
  expect(untitled("New chat")).toBe(true)
  expect(untitled("Ideas")).toBe(false)
})

test("a status says who works, who asks and what failed; idle says nothing", () => {
  const s = (over: Partial<ChatStatus>): ChatStatus => ({ chatId: "c", state: "idle", agentId: null, label: "", unread: false, updatedAt: 0, ...over })
  expect(statusKey(s({ state: "running" }))).toBe("status.running")
  expect(statusKey(s({ state: "running", agentIds: ["a", "b"] }))).toBe("status.runningMany")
  expect(statusKey(s({ state: "waiting", label: "question" }))).toBe("status.asking")
  expect(statusKey(s({ state: "waiting" }))).toBe("status.waiting")
  expect(statusKey(s({ state: "failed" }))).toBe("status.failed")
  expect(statusKey(s({}))).toBeNull()
})

test("the engine's reason for a refused folder is a catalog key, else its own message is used", () => {
  expect(folderRefusalKey({ reason: "missing" })).toBe("workspace.invalid.missing")
  expect(folderRefusalKey({ reason: "forbidden" })).toBe("workspace.invalid.forbidden")
  expect(folderRefusalKey({ reason: "other" })).toBeNull()
  expect(folderRefusalKey(undefined)).toBeNull()
})

test("a local connector is a command with its arguments and an environment; a remote one an address", () => {
  expect(connectorBody({ kind: "local", name: " docs ", target: "npx  -y docs", env: "TOKEN = abc\nbad\n=x" }, "p1")).toEqual({
    projectId: "p1", name: "docs", command: "npx", args: ["-y", "docs"], url: "", env: { TOKEN: "abc" }, mode: "approve", auth: "none"
  })
  expect(connectorBody({ kind: "key", name: "api", target: " https://x.test/mcp ", env: "Authorization=Bearer t" }, null)).toMatchObject({ projectId: null, command: "", args: [], url: "https://x.test/mcp", env: { Authorization: "Bearer t" }, auth: "none" })
  expect(connectorBody({ kind: "oauth", name: "o", target: "https://x.test", env: "A=b" }, null)).toMatchObject({ env: {}, auth: "oauth" })
  expect(envLines("A=b=c")).toEqual({ A: "b=c" })
  expect(MODES).toEqual(["read", "approve", "auto"])
})

test("a copied MCP config fills the form: a command, a URL with headers, or nothing", () => {
  expect(parsePasted('{"mcpServers":{"fs":{"command":"bunx","args":["-y","server-fs","~/dev"],"env":{"A":"1"}}}}')).toEqual({ kind: "local", name: "fs", target: "bunx -y server-fs ~/dev", env: "A=1" })
  expect(parsePasted('{"web":{"url":"https://x.test/mcp","headers":{"Authorization":"Bearer t"}}}')).toEqual({ kind: "key", name: "web", target: "https://x.test/mcp", env: "Authorization=Bearer t" })
  expect(parsePasted('{"web":{"url":"https://x.test/mcp"}}')?.kind).toBe("open")
  expect(parsePasted("not json")).toBeNull()
  expect(parsePasted("[]")).toBeNull()
  expect(parsePasted('{"x":{}}')).toBeNull()
})

test("a connector's address and what read-only hides", () => {
  expect(address({ url: "", command: "npx", args: ["-y", "docs"] })).toBe("npx -y docs")
  expect(address({ url: "https://x.test", command: "", args: [] })).toBe("https://x.test")
  expect(hiddenInReadMode(true, "write")).toBe(true)
  expect(hiddenInReadMode(true, "read")).toBe(false)
  expect(hiddenInReadMode(false, "sensitive")).toBe(false)
})

describe("groupChats", () => {
  const chat = (id: string, createdAt: number) => ({ id, createdAt })
  const st = (chatId: string, state: "running" | "waiting" | "failed" | "idle") => ({ chatId, state, agentId: null, label: "", unread: false, updatedAt: 0 }) as never
  it("puts what needs the person first, then what runs, then the rest, newest first", () => {
    const groups = groupChats([chat("a", 1), chat("b", 2), chat("c", 3), chat("d", 4)], { a: st("a", "idle"), b: st("b", "running"), c: st("c", "waiting"), d: st("d", "failed") })
    expect(groups.map((g) => [g.group, g.chats.map((c) => c.id)])).toEqual([["needs", ["d", "c"]], ["working", ["b"]], ["idle", ["a"]]])
  })
  it("leaves empty groups out", () => {
    expect(groupChats([chat("a", 1)], {}).map((g) => g.group)).toEqual(["idle"])
  })
})

describe("usageOf", () => {
  const row = (day: number, projectId: string | null, turns: number, cost: number | null) => ({ day, projectId, turns, inputTokens: 10, outputTokens: 5, cost })
  it("adds this project's last days only, and leaves the cost empty when nothing is priced", () => {
    const now = 100 * 86_400_000
    const rows = [row(now - 86_400_000, "p", 2, 0.5), row(now - 2 * 86_400_000, "p", 1, null), row(now - 40 * 86_400_000, "p", 9, 9), row(now, "other", 7, 7)]
    expect(usageOf(rows, "p", now)).toEqual({ turns: 3, tokens: 30, cost: 0.5 })
    expect(usageOf([row(now, "p", 1, null)], "p", now).cost).toBeNull()
  })
})
