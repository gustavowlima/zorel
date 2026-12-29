// Several accounts of one service in a real turn: each is a server of its own, and a call reaches the one it names.
import { afterAll, expect, test } from "bun:test"
import { DEFAULT_PERMISSIONS } from "@zorel/contracts"
import { Effect } from "effect"
import { Store } from "#server/db"
import { runWith, scripted, texts, until } from "#server/fixtures/scripted-team"
import { Runtime } from "#server/runtime"
import { oauthKey, Secrets } from "#server/secrets"

const calls: string[] = []
// One account: an MCP server that notes who was called.
const account = (who: string) =>
  Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      if (req.method !== "POST") return new Response(null, { status: 405 })
      const m = (await req.json()) as { id?: number; method: string }
      if (m.id === undefined) return new Response(null, { status: 202 })
      if (m.method === "tools/call") calls.push(who)
      const result =
        m.method === "initialize" ? { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: who, version: "1" } }
        : m.method === "tools/list" ? { tools: [{ name: "create_issue", inputSchema: { type: "object" } }] }
        : { content: [{ type: "text", text: `made by ${who}` }] }
      return Response.json({ jsonrpc: "2.0", id: m.id, result })
    }
  })
const mine = account("mine")
const team = account("team")
const twin = account("twin")
afterAll(() => {
  for (const s of [mine, team, twin]) void s.stop(true)
})
const connector = (at: { port: number | undefined }, name: string, ownerId: string | null, mode: "auto" | "approve" = "auto") =>
  ({ projectId: null, ownerId, name, command: "", args: [], url: `http://127.0.0.1:${at.port}/mcp`, envKeys: [], mode, auth: "none" }) as const

test("connectors of one name are told apart, on the approval card too, and each call reaches its own", () =>
  runWith(
    scripted(async (t) => {
      const said: string[] = []
      for (const name of ["GitHub_personal__create_issue", "GitHub_team__create_issue", "GitHub_team_2__create_issue", "Jira_Z___create_issue", "Jira_Z___create_issue_2"]) said.push(await t.call(name, {}))
      return said.join("\n")
    }),
    Effect.gen(function* () {
      const store = yield* Store
      const runtime = yield* Runtime
      const own = yield* store.createMcpServer(connector(mine, "GitHub", "local"))
      const teams = yield* store.createMcpServer(connector(team, "GitHub", null, "approve"))
      const other = yield* store.createMcpServer(connector(twin, "GitHub", null))
      // Names an agent can't be shown apart: a tool's name has no accents.
      const first = yield* store.createMcpServer(connector(mine, "Jira · Zé", null))
      const second = yield* store.createMcpServer(connector(twin, "Jira · Zá", null))
      const grants = Object.fromEntries([own, teams, other, first, second].map((s) => [s.id, "write" as const]))
      const agent = yield* store.createAgent({ name: "Lead", instructions: "", model: "x/y", access: "workspace", permissions: { ...DEFAULT_PERMISSIONS, grants } })
      const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: "x/y" })
      yield* runtime.send({ chatId: chat.id, clientId: "a", text: "go" })
      yield* until(() => Effect.map(store.openApprovals(), (a) => a.length > 0))
      const card = (yield* store.openApprovals())[0]!
      expect(JSON.stringify(card)).toContain("GitHub · team")
      yield* runtime.decide(card.id, "approved")
      yield* until(() => Effect.map(texts(store, chat.id), (m) => m.length === 2))
      expect(calls).toEqual(["mine", "team", "twin", "mine", "twin"])
    })
  ))

test("a turn waiting for a service goes on when any account of it is connected", () => {
  let turns = 0
  return runWith(
    scripted(async (t) => (++turns === 1 ? await t.call("zorel_request_access", { what: "GitHub", level: "read", reason: "to read issues" }) : "going on")),
    Effect.gen(function* () {
      const store = yield* Store
      const runtime = yield* Runtime
      const agent = yield* store.createAgent({ name: "Lead", instructions: "", model: "x/y", access: "workspace" })
      const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: "x/y" })
      yield* runtime.send({ chatId: chat.id, clientId: "a", text: "go" })
      yield* until(() => Effect.map(store.openApprovals(), (a) => a.length > 0))
      yield* runtime.decide((yield* store.openApprovals())[0]!.id, "approved")
      yield* store.createMcpServer(connector(mine, "GitHub · Work", "local"))
      yield* until(() => Effect.map(texts(store, chat.id), (m) => m.includes("going on")), 800)
    })
  )
}, 15_000)

test("a turn waiting for an MCP server given by its address goes on once the person signed in, whatever they called it", () => {
  let turns = 0
  return runWith(
    scripted(async (t) => (++turns === 1 ? await t.call("zorel_request_access", { what: `http://127.0.0.1:${mine.port}/mcp`, level: "read", reason: "you asked" }) : "going on")),
    Effect.gen(function* () {
      const store = yield* Store
      const runtime = yield* Runtime
      const secrets = yield* Secrets
      const agent = yield* store.createAgent({ name: "Lead", instructions: "", model: "x/y", access: "workspace" })
      const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: "x/y" })
      yield* runtime.send({ chatId: chat.id, clientId: "a", text: "go" })
      yield* until(() => Effect.map(store.openApprovals(), (a) => a.length > 0))
      const card = (yield* store.openApprovals())[0]!
      expect(card.summary).toBe(`http://127.0.0.1:${mine.port}/mcp`)
      yield* runtime.decide(card.id, "approved")
      const added = yield* store.createMcpServer({ ...connector(mine, "Demo", "local"), auth: "oauth" })
      yield* Effect.sleep(4_000) // longer than one look: added but not signed in to isn't there yet
      expect(turns).toBe(1)
      yield* secrets.set(oauthKey(added.id, "local"), JSON.stringify({ tokens: { access_token: "x", token_type: "Bearer" } }))
      yield* until(() => Effect.map(texts(store, chat.id), (m) => m.includes("going on")), 800)
    })
  )
}, 20_000)
