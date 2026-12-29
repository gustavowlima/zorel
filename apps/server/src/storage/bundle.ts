// Spec 023: copying items between workspaces. The source exports the checked items as a WorkspaceBundle (names in
// place of ids, no secret ever), the target imports it in one transaction and everything arrives inert: connectors
// off and signed out (their keychain entries are keyed by the new id, so nothing is found), routines paused with a
// fresh webhook address, full access and "no sandbox" turned down, allowed-for-good calls and lent folders dropped,
// accounts this engine doesn't have dropped. Names that are taken get " (2)", " (3)"…
import { type Agent, type AgentPermissions, BUNDLE_ITEMS, type BundleItem, type BundleRoutine, type BundleSkip, type FailoverTarget, type FlowGraph, isTeammate, LIMIT_NAMES, LIMITS, type LimitName, type McpServer, type RoutineWatch, type WorkspaceBundle, type WorkspaceBundleSummary, validateFlow } from "@zorel/contracts"
import { Effect } from "effect"
import { handleFromName, type Repository } from "#server/db"
import { FAILOVER_KEY, parseFailover, readLimits } from "#server/runtime"
import { createRoutineFor } from "#server/routines/schedule"
import { personZone, profileOf, saveProfile } from "#server/routines/time-profile"

const MEMORY_MODEL = "memoryModel" // the Preferences key (main.ts, chat.ts)

// "agents,skills" → the items; absent: all of them; undefined when one isn't an item.
export function parseItems(raw: string | undefined): ReadonlyArray<BundleItem> | undefined {
  if (raw === undefined || raw.trim() === "") return BUNDLE_ITEMS
  const items = [...new Set(raw.split(",").map((s) => s.trim()).filter(Boolean))]
  return items.every((i): i is BundleItem => (BUNDLE_ITEMS as ReadonlyArray<string>).includes(i)) ? items : undefined
}

// The limits as the bundle carries them: each clamped to its bounds, so the target's BundleSettings schema accepts the bundle.
const boundedLimits = (limits: Record<LimitName, number>): Record<LimitName, number> => {
  const out = { ...limits }
  for (const name of LIMIT_NAMES) out[name] = Math.min(LIMITS[name].max, Math.max(LIMITS[name].min, limits[name]))
  return out
}

// Every serverId of a flow mapped by `to`; undefined when one has no match.
const remapFlow = (graph: FlowGraph, to: (id: string) => string | undefined): FlowGraph | undefined => {
  const nodes: Array<FlowGraph["nodes"][number]> = []
  for (const n of graph.nodes) {
    const id = n.kind === "tool" || n.kind === "trigger" ? n.config.serverId : undefined
    const serverId = id === undefined ? undefined : to(id)
    if (id !== undefined && serverId === undefined) return undefined
    nodes.push(serverId === undefined ? n : ({ ...n, config: { ...n.config, serverId } } as typeof n))
  }
  return { ...graph, nodes }
}
const remapWatch = (w: RoutineWatch | null, to: (id: string) => string | undefined): RoutineWatch | null | undefined => {
  if (!w) return null
  const serverId = to(w.serverId)
  return serverId === undefined ? undefined : { ...w, serverId }
}

// ---------- export ----------

export const exportBundle = (store: Repository, items: ReadonlyArray<BundleItem>, ownerId: string) =>
  Effect.gen(function* () {
    const want = new Set(items)
    const servers = (yield* store.unscopedMcpServers()).filter((s) => s.ownerId === null) // a person's own connector never travels in a bundle
    const serverName = (id: string) => servers.find((s) => s.id === id)?.name ?? id
    // Every teammate travels (agents belong to the workspace, spec 041).
    const agents = (yield* store.agents()).filter(isTeammate)
    const agentName = new Map(agents.map((a) => [a.id, a.name]))
    const teams = (yield* store.teams()).filter((t) => t.projectId === null)

    const bundleAgents = want.has("agents")
      ? agents.map((a) => {
          const { always: _always, lent: _lent, ...permissions } = a.permissions
          const grants = Object.fromEntries(Object.entries(a.permissions.grants).flatMap(([id, g]) => (servers.some((s) => s.id === id) ? [[serverName(id), g]] : [])))
          return {
            name: a.name, title: a.title, description: a.description, instructions: a.instructions, model: a.model, accountId: a.accountId,
            effort: a.effort, failover: a.failover, access: a.access, permissions: { ...permissions, grants, always: [] }, memory: a.memory, knowledge: a.knowledge,
            tokenBudget: a.tokenBudget, budgetPeriod: a.budgetPeriod, replyTokens: a.replyTokens, color: a.color ?? null, teams: teams.filter((t) => t.agentIds.includes(a.id)).map((t) => t.name)
          }
        })
      : []

    // Skills for everyone or an agent's own; each agent named. One naming an agent that doesn't travel stays.
    const skills = want.has("skills")
      ? (yield* store.activeMemories(["user", ...agents.map((a) => `agent:${a.id}`)], "skill", ownerId)).flatMap((m) => {
          const owner = m.scope.startsWith("agent:") ? (agentName.get(m.scope.slice(6)) ?? null) : null
          const names = (m.agents ?? []).map((id) => agentName.get(id))
          if (names.some((n) => n === undefined)) return []
          return [{ title: m.title, text: m.text, owner, agents: names as string[] }]
        })
      : []

    const connectors = want.has("connectors")
      ? servers.filter((s) => s.projectId === null).map((s) => ({ name: s.name, command: s.command, args: s.args, url: s.url, envKeys: s.envKeys, mode: s.mode, auth: s.auth }))
      : []

    const about = want.has("about") ? (yield* store.activeMemories(["user"], "fact", ownerId)).map((m) => ({ text: m.text, essential: m.essential ?? false })) : []

    const settings = want.has("settings")
      ? yield* Effect.gen(function* () {
          const time = yield* profileOf(store)
          return {
            memoryModel: (yield* store.preference(MEMORY_MODEL)) ?? "",
            ...boundedLimits(yield* readLimits(store)),
            failover: parseFailover(yield* store.preference(FAILOVER_KEY)),
            timeProfile: { timeZone: time.zone, quietHours: time.quiet, dayStartSet: time.dayStart.set }
          }
        })
      : null

    const routines: BundleRoutine[] = []
    if (want.has("routines"))
      for (const r of yield* store.routines()) {
        const agent = agentName.get(r.agentId)
        if (!agent) continue // a project agent's routine stays with the project
        const graph = r.version !== null ? yield* store.versionOf(r.id, r.version) : undefined
        const { pageId: _page, ...delivery } = r.delivery
        routines.push({
          name: r.name, agent, prompt: r.prompt, cron: r.cron, schedule: r.schedule, webhook: r.token !== null,
          watch: remapWatch(r.watch, serverName) ?? null, watchEvery: ([1, 5, 15, 60] as const).find((m) => m === r.watchEvery) ?? 5,
          onDayStart: r.onDayStart, lookFirst: r.lookFirst, tell: r.tell, urgent: r.urgent, runIn: r.runIn === "new" ? "new" : "own",
          delivery: { ...delivery, channels: delivery.channels.filter((c) => c !== "page"), ...(delivery.connectors && { connectors: delivery.connectors.map((d) => ({ ...d, serverId: serverName(d.serverId) })) }) },
          flow: graph ? (remapFlow(graph, serverName) ?? null) : null
        })
      }

    return { v: 1, exportedAt: Date.now(), items: [...want], agents: bundleAgents, skills, connectors, about, settings, routines } satisfies WorkspaceBundle
  })

// ---------- import ----------

// `name`, or `name (2)`, `name (3)`… whichever `key` of it isn't taken yet (then taken). Kept within 80 characters.
const freeName = (name: string, taken: Set<string>, key: (n: string) => string) => {
  let n = name
  for (let i = 2; taken.has(key(n)); i++) n = `${name.slice(0, 80 - ` (${i})`.length).trimEnd()} (${i})`
  taken.add(key(n))
  return n
}
const lower = (n: string) => n.toLowerCase()

export const importBundle = (store: Repository, bundle: WorkspaceBundle, ownerId: string) =>
  store.atomically(
    Effect.gen(function* () {
      const skipped: BundleSkip[] = []
      const summary = { agents: 0, skills: 0, connectors: 0, facts: 0, routines: 0, settings: false }
      const accounts = new Set((yield* store.accounts()).map((a) => a.id))
      const account = (id: string | null) => (id && accounts.has(id) ? id : null)
      const failover = (list: ReadonlyArray<FailoverTarget>) => list.map((f) => ({ ...f, accountId: account(f.accountId) }))

      // Connectors first: agents' grants and routines name them. Off and signed out; env values never came.
      const existing = yield* store.unscopedMcpServers()
      const serverNames = new Set(existing.map((s) => lower(s.name)))
      const serverByName = new Map(existing.filter((s) => s.projectId === null).map((s) => [s.name, s.id]))
      for (const c of bundle.connectors) {
        if (c.auth === "oauth" && !c.url) {
          skipped.push({ kind: "connectors", name: c.name, reason: "invalid" })
          continue
        }
        const s: McpServer = yield* store.createMcpServer({ projectId: null, ownerId: null, name: freeName(c.name, serverNames, lower), command: c.command, args: c.args, url: c.url, envKeys: c.envKeys, mode: c.mode, auth: c.auth })
        yield* store.updateMcpServer(s.id, { enabled: false })
        serverByName.set(c.name, s.id) // the bundle's name now means the copy
        summary.connectors++
      }
      const server = (name: string) => serverByName.get(name)

      // Agents: the bundle's names, then the target's own teammates of that name, resolve what skills and routines name.
      const all = yield* store.agents()
      const teams = (yield* store.teams()).filter((t) => t.projectId === null)
      const teamByName = new Map(teams.map((t) => [lower(t.name), t.id]))
      const handles = new Set([...all.filter((a) => !a.builtin).map((a) => handleFromName(a.name)), ...teams.map((t) => handleFromName(t.name))])
      const agentByName = new Map(all.filter(isTeammate).map((a) => [a.name, a]))
      for (const b of bundle.agents) {
        const { always: _always, lent: _lent, grants, computer, ...rest } = b.permissions
        const permissions: AgentPermissions = {
          ...rest,
          always: [],
          grants: Object.fromEntries(Object.entries(grants).flatMap(([name, g]) => (server(name) ? [[server(name)!, g]] : []))),
          ...(computer && { computer: computer === "host" ? "none" : computer })
        }
        const a: Agent = yield* store.createAgent({
          name: freeName(b.name, handles, handleFromName), title: b.title, description: b.description, instructions: b.instructions, model: b.model,
          accountId: account(b.accountId), effort: b.effort, failover: failover(b.failover), access: b.access === "full" ? "ask" : b.access, permissions, memory: b.memory, knowledge: b.knowledge, color: b.color ?? null
        })
        // A bundle from before the budget had a period: its monthlyTokens is the budget over a month.
        const tokenBudget = b.tokenBudget ?? b.monthlyTokens ?? null
        const limited = tokenBudget !== null || b.replyTokens !== null ? yield* store.updateAgent(a.id, { tokenBudget, budgetPeriod: b.budgetPeriod ?? "month", replyTokens: b.replyTokens }) : a
        agentByName.set(b.name, limited ?? a)
        summary.agents++
        const teamIds: string[] = []
        for (const name of b.teams) {
          let id = teamByName.get(lower(name))
          if (!id) {
            if (handles.has(handleFromName(name))) continue // an agent answers to that @handle already
            handles.add(handleFromName(name))
            id = yield* store.createTeam({ projectId: null, name, agentIds: [] })
            teamByName.set(lower(name), id)
          }
          teamIds.push(id)
        }
        if (teamIds.length) yield* store.setAgentTeams(a.id, teamIds)
      }
      const agent = (name: string) => agentByName.get(name)

      for (const s of bundle.skills) {
        const owner = s.owner === null ? null : agent(s.owner)
        const ids = s.agents.map((n) => agent(n)?.id)
        if (owner === undefined || ids.some((id) => id === undefined)) {
          skipped.push({ kind: "skills", name: s.title, reason: "agent_missing" })
          continue
        }
        const kept = yield* store.addMemory({ scope: owner ? `agent:${owner.id}` : "user", kind: "skill", title: s.title, text: s.text, state: "active", origin: "manual", chatId: null, owner: ownerId, agents: ids as string[] })
        if (kept) summary.skills++
        else skipped.push({ kind: "skills", name: s.title, reason: "exists" })
      }

      for (const f of bundle.about) {
        const kept = yield* store.addMemory({ scope: "user", kind: "fact", text: f.text, state: "active", origin: "manual", chatId: null, owner: ownerId })
        if (!kept) {
          skipped.push({ kind: "about", name: f.text.slice(0, 80), reason: "exists" })
          continue
        }
        if (f.essential) yield* store.updateMemory(kept.id, { essential: true })
        summary.facts++
      }

      if (bundle.settings) {
        const s = bundle.settings
        yield* store.setPreference(MEMORY_MODEL, s.memoryModel)
        // A limit the bundle lacks (made before it existed) keeps the target's own value; the rest are written as text.
        for (const name of LIMIT_NAMES) {
          const value = s[name]
          if (value !== undefined) yield* store.setPreference(name, String(value))
        }
        yield* store.setPreference(FAILOVER_KEY, JSON.stringify(failover(s.failover)))
        if (!(yield* saveProfile(store, s.timeProfile))) skipped.push({ kind: "settings", name: "timeProfile", reason: "invalid" })
        summary.settings = true
      }

      const routineNames = new Set((yield* store.routines()).map((r) => lower(r.name)))
      for (const r of bundle.routines) {
        const a = agent(r.agent)
        if (!a) {
          skipped.push({ kind: "routines", name: r.name, reason: "agent_missing" })
          continue
        }
        const watch = remapWatch(r.watch, server)
        const connectors = r.delivery.connectors?.map((d) => ({ ...d, serverId: server(d.serverId) }))
        const flow = r.flow && remapFlow(r.flow, server)
        if (watch === undefined || connectors?.some((d) => d.serverId === undefined) || flow === undefined) {
          skipped.push({ kind: "routines", name: r.name, reason: "connector_missing" })
          continue
        }
        if (flow && !validateFlow(flow).ok) {
          skipped.push({ kind: "routines", name: r.name, reason: "invalid" })
          continue
        }
        const { pageId: _page, ...delivery } = r.delivery
        const created = yield* createRoutineFor(store, a, {
          name: freeName(r.name, routineNames, lower), prompt: r.prompt, cron: r.cron, webhook: r.webhook, watch, onDayStart: r.onDayStart,
          lookFirst: r.lookFirst && (watch !== null || r.webhook), tell: r.tell, urgent: r.urgent, runIn: r.runIn,
          delivery: { ...delivery, channels: delivery.channels.filter((c) => c !== "page"), ...(connectors && { connectors: connectors as Array<(typeof connectors)[number] & { serverId: string }> }) }
        }, yield* personZone(store, ownerId)).pipe(Effect.option)
        if (created._tag === "None") {
          skipped.push({ kind: "routines", name: r.name, reason: "invalid" }) // a cron this engine refuses
          continue
        }
        // Paused: it runs once the person turns it on here.
        yield* store.updateRoutine(created.value.id, { enabled: false, nextRunAt: null, schedule: r.schedule, watchEvery: r.watchEvery })
        if (flow) yield* store.addVersion(created.value.id, flow)
        summary.routines++
      }
      return { ...summary, skipped } satisfies WorkspaceBundleSummary
    })
  )
