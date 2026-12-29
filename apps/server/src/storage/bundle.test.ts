// Spec 023: a bundle exported from one data folder and imported into another arrives whole, renamed where names are
// taken, linked by name, inert, and never carries a secret.
import { expect, test } from "bun:test"
import type { WorkspaceBundle } from "@zorel/contracts"
import { Effect } from "effect"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { exportBundle, importBundle, parseItems } from "./bundle"
import { type Repository, Store } from "#server/db"
import { createRoutineFor } from "#server/routines/schedule"

process.env.ZOREL_HOME = mkdtempSync(join(tmpdir(), "zorel-bundle-home-")) // never the real ~/.zorel
const SECRET = "planted-secret-7f3a9c" // gitleaks:allow (fake)
const home = () => join(mkdtempSync(join(tmpdir(), "zorel-bundle-")), "zorel.db")
const on = <A>(db: string, f: (s: Repository) => Effect.Effect<A>) =>
  Effect.runPromise(Effect.scoped(Effect.gen(function* () { return yield* f(yield* Store) })).pipe(Effect.provide(Store.layer(db))))

// A source with one of each thing, plus what must never travel.
async function seed() {
  const db = home()
  await on(db, (s) =>
    Effect.gen(function* () {
      const gh = yield* s.createMcpServer({ projectId: null, ownerId: null, name: "GitHub", command: "npx", args: ["-y", "gh-mcp"], url: "", envKeys: ["GITHUB_TOKEN"], mode: "approve", auth: "none" })
      yield* s.createMcpServer({ projectId: null, ownerId: null, name: "Linear", command: "", args: [], url: "https://mcp.linear.app/sse", envKeys: [], mode: "read", auth: "oauth" })
      const ana = yield* s.createAgent({
        name: "Ana", instructions: "Reviews PRs.", model: "claude-cli/sonnet", accountId: "acc-only-here", access: "full",
        failover: [{ model: "codex-cli/gpt-5", accountId: "acc-only-here" }],
        permissions: { web: true, browser: false, grants: { [gh.id]: "write" }, always: [`${gh.id}:delete_repo`], computer: "host", lent: ["/Users/someone/secret"] }
      })
      yield* s.updateAgent(ana.id, { tokenBudget: 5_000_000, budgetPeriod: "week", color: "sky" })
      const bruno = yield* s.createAgent({ name: "Bruno", instructions: "Writes.", model: "claude-cli/sonnet", access: "workspace" })
      const p = yield* s.createProject({ name: "Loja", brief: "" })
      yield* s.createTeam({ projectId: null, name: "Ops", agentIds: [ana.id] })
      yield* s.addMemory({ scope: "user", kind: "skill", title: "Review", text: "1. Read the diff.", state: "active", origin: "manual", chatId: null, agents: [ana.id] })
      yield* s.addMemory({ scope: `agent:${bruno.id}`, kind: "skill", title: "Draft", text: "Write a draft first.", state: "active", origin: "manual", chatId: null })
      const fact = yield* s.addMemory({ scope: "user", kind: "fact", text: "Prefers small PRs.", state: "active", origin: "manual", chatId: null })
      yield* s.updateMemory(fact!.id, { essential: true })
      yield* s.addMemory({ scope: `project:${p.id}`, kind: "fact", text: "The shop ships on Fridays.", state: "active", origin: "manual", chatId: null })
      yield* s.addMemory({ scope: `agent:${ana.id}`, kind: "fact", text: "Ana learned the CI is slow.", state: "active", origin: "manual", chatId: null })
      yield* s.setPreference("maxRunning", "2")
      yield* s.setPreference("maxAutomaticPerHour", "12")
      yield* s.setPreference("sessionMaxContext", "120000")
      yield* s.setPreference("memoryModel", "anthropic/claude-haiku-4-5")
      yield* s.setPreference("failover", JSON.stringify([{ model: "codex-cli/gpt-5", accountId: "acc-only-here" }]))
      yield* s.setPreference("timeZone", "America/Sao_Paulo")
      const r = yield* createRoutineFor(s, ana, { name: "Triage", prompt: "Look at new issues.", cron: "0 9 * * 1-5", webhook: true, watch: { serverId: gh.id, tool: "list_issues", args: { repo: "a/b" } }, delivery: { channels: ["notify", "page"], pageId: "page-1" } }).pipe(Effect.orDie)
      yield* s.updateRoutine(r.id, { token: SECRET }) // the webhook's address is a secret
      yield* createRoutineFor(s, ana, { name: "Ghost", prompt: "x", cron: null, webhook: false }).pipe(Effect.orDie)
    })
  )
  return db
}

test("every item makes the trip: linked by name, inert, and no secret or source id in the bundle", async () => {
  const from = await seed()
  const bundle = await on(from, (s) => exportBundle(s, parseItems(undefined)!, "local"))
  const json = JSON.stringify(bundle)
  expect(json).not.toContain(SECRET)
  expect(json).not.toContain("/Users/someone/secret")
  expect(json).not.toContain("The shop ships on Fridays") // a project's fact stays
  expect(json).not.toContain("Ana learned") // an agent's fact stays
  expect(bundle.agents.map((a) => a.name)).toEqual(["Ana", "Bruno"]) // not the project's agent
  const sourceIds = await on(from, (s) => Effect.map(Effect.all([s.agents(), s.unscopedMcpServers()]), ([a, m]) => [...a, ...m].map((x) => x.id)))
  for (const id of sourceIds) expect(json).not.toContain(id)

  const to = home()
  const summary = await on(to, (s) => importBundle(s, bundle, "local"))
  expect(summary).toEqual({ agents: 2, skills: 2, connectors: 2, facts: 1, routines: 2, settings: true, skipped: [] })

  await on(to, (s) =>
    Effect.gen(function* () {
      const servers = yield* s.unscopedMcpServers()
      expect(servers.map((m) => [m.name, m.enabled, m.envKeys])).toEqual([["GitHub", false, ["GITHUB_TOKEN"]], ["Linear", false, []]])
      const gh = servers[0]!
      const [ana, bruno] = yield* s.agents()
      expect(ana!.access).toBe("ask") // full → ask
      expect(ana!.accountId).toBeNull() // no such account here
      expect(ana!.failover).toEqual([{ model: "codex-cli/gpt-5", accountId: null }])
      expect(ana!.permissions).toEqual({ web: true, browser: false, grants: { [gh.id]: "write" }, always: [], computer: "none" })
      expect([ana!.tokenBudget, ana!.budgetPeriod]).toEqual([5_000_000, "week"])
      expect(ana!.color).toBe("sky") // its colour comes along
      expect(bruno!.color).toBeNull()
      expect(bruno!.access).toBe("workspace")
      expect((yield* s.teams()).map((t) => [t.name, t.agentIds])).toEqual([["Ops", [ana!.id]]])
      const skills = yield* s.activeMemories(["user", `agent:${bruno!.id}`], "skill", "local")
      expect(skills.find((m) => m.title === "Review")!.agents).toEqual([ana!.id])
      expect(skills.find((m) => m.title === "Draft")!.scope).toBe(`agent:${bruno!.id}`)
      const facts = (yield* s.memories("local")).filter((m) => m.kind === "fact")
      expect(facts.map((m) => [m.scope, m.text, m.essential])).toEqual([["user", "Prefers small PRs.", true]])
      expect(yield* s.preference("maxRunning")).toBe("2")
      expect(yield* s.preference("maxAutomaticPerHour")).toBe("12")
      expect(yield* s.preference("sessionMaxContext")).toBe("120000")
      expect(yield* s.preference("memoryModel")).toBe("anthropic/claude-haiku-4-5")
      expect(JSON.parse((yield* s.preference("failover"))!)).toEqual([{ model: "codex-cli/gpt-5", accountId: null }])
      expect(yield* s.preference("timeZone")).toBe("America/Sao_Paulo")
      const triage = (yield* s.routines()).find((r) => r.name === "Triage")!
      expect([triage.enabled, triage.nextRunAt, triage.agentId, triage.watch?.serverId, triage.cron]).toEqual([false, null, ana!.id, gh.id, "0 9 * * 1-5"])
      expect(triage.token).not.toBeNull()
      expect(triage.token).not.toBe(SECRET) // a new address
      expect(triage.delivery).toEqual({ channels: ["notify"] }) // pages don't travel
      expect(yield* s.projects()).toEqual([]) // never projects
    })
  )
})

test("taken names get (2), and what a copy names follows the copy", async () => {
  const from = await seed()
  const bundle = await on(from, (s) => exportBundle(s, parseItems(undefined)!, "local"))
  const to = home()
  await on(to, (s) => importBundle(s, bundle, "local"))
  const again = await on(to, (s) => importBundle(s, bundle, "local"))
  expect(again.agents).toBe(2)
  expect(again.skills).toBe(1) // the agent-wide one is new (another agent's); the shared one is already there
  expect(again.skipped).toEqual([
    { kind: "skills", name: "Review", reason: "exists" },
    { kind: "about", name: "Prefers small PRs.", reason: "exists" }
  ])
  await on(to, (s) =>
    Effect.gen(function* () {
      const servers = yield* s.unscopedMcpServers()
      expect(servers.map((m) => m.name)).toEqual(["GitHub", "Linear", "GitHub (2)", "Linear (2)"])
      const agents = yield* s.agents()
      expect(agents.map((a) => a.name)).toEqual(["Ana", "Bruno", "Ana (2)", "Bruno (2)"])
      const ana2 = agents[2]!
      expect(Object.keys(ana2.permissions.grants)).toEqual([servers[2]!.id])
      const triage2 = (yield* s.routines()).find((r) => r.name === "Triage (2)")!
      expect([triage2.agentId, triage2.watch?.serverId]).toEqual([ana2.id, servers[2]!.id])
      expect((yield* s.teams()).map((t) => t.agentIds.length)).toEqual([2]) // both Anas in the one Ops team
    })
  )
})

test("only the asked items travel; an unknown item is refused", async () => {
  const from = await seed()
  expect(parseItems("agents, about")).toEqual(["agents", "about"])
  expect(parseItems("agents,projects")).toBeUndefined()
  const bundle = await on(from, (s) => exportBundle(s, parseItems("agents,about")!, "local"))
  expect(bundle.items).toEqual(["agents", "about"])
  expect([bundle.skills, bundle.connectors, bundle.routines, bundle.settings]).toEqual([[], [], [], null])
  // Grants follow the connectors only when those travel too: here GitHub isn't in the target, so it's dropped.
  const to = home()
  await on(to, (s) => importBundle(s, bundle, "local"))
  const [ana] = await on(to, (s) => s.agents())
  expect(ana!.permissions.grants).toEqual({})
})

test("a routine or skill naming an agent or connector that is nowhere is skipped, named", async () => {
  const to = home()
  const bundle: WorkspaceBundle = {
    v: 1, exportedAt: 0, items: ["skills", "routines"], agents: [], connectors: [], about: [], settings: null,
    skills: [{ title: "Lone", text: "Steps.", owner: null, agents: ["Nobody"] }],
    routines: [
      { name: "Orphan", agent: "Nobody", prompt: "x", cron: null, schedule: null, webhook: false, watch: null, watchEvery: 5, onDayStart: false, lookFirst: false, delivery: { channels: ["notify"] }, tell: "something", urgent: false, runIn: "own", flow: null }
    ]
  }
  await on(to, (s) => s.createAgent({ name: "Here", instructions: "", model: "claude-cli/sonnet" }))
  const watching = { ...bundle.routines[0]!, name: "Watcher", agent: "Here", watch: { serverId: "Slack", tool: "list", args: {} } }
  const summary = await on(to, (s) => importBundle(s, { ...bundle, routines: [...bundle.routines, watching] }, "local"))
  expect(summary.skipped).toEqual([
    { kind: "skills", name: "Lone", reason: "agent_missing" },
    { kind: "routines", name: "Orphan", reason: "agent_missing" },
    { kind: "routines", name: "Watcher", reason: "connector_missing" }
  ])
  expect(await on(to, (s) => s.routines())).toEqual([])
})

test("a bundle from before the budget had a period: its monthlyTokens is the budget over a month", async () => {
  const to = home()
  const legacy: WorkspaceBundle = {
    v: 1, exportedAt: 0, items: ["agents"], connectors: [], about: [], settings: null, skills: [], routines: [],
    agents: [{
      name: "Old", title: "", description: "", instructions: "", model: "claude-cli/sonnet", accountId: null, effort: null, failover: [], access: "workspace",
      permissions: { web: true, browser: true, grants: {}, always: [] }, memory: "ask", knowledge: "read", monthlyTokens: 3_000_000, replyTokens: null, teams: []
    }]
  }
  await on(to, (s) => importBundle(s, legacy, "local"))
  const [a] = await on(to, (s) => s.agents())
  expect([a!.tokenBudget, a!.budgetPeriod]).toEqual([3_000_000, "month"])
})

test("an import is one transaction: a failure halfway leaves nothing", async () => {
  const db = home()
  await on(db, (s) => s.atomically(Effect.andThen(s.createAgent({ name: "Half", instructions: "", model: "claude-cli/sonnet" }), Effect.die("boom")))).catch(() => undefined)
  expect(await on(db, (s) => s.agents())).toEqual([])
})
