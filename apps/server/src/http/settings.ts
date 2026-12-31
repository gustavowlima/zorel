import { discovered, pickedEntries, serializePicks } from "#server/memory/file-skills"
import { Api, CliInstallFailed, DesktopInstallFailed, isTeammate, USAGE_DAYS, type UsageSample } from "@zorel/contracts"
import { Effect, type FileSystem, Schedule } from "effect"
import type { HttpClient } from "effect/http"
import type { ChildProcessSpawner } from "effect/process"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { DataDir } from "#server/storage/data-dir"
import { Store, type Repository } from "../db"
import { listModels } from "../engines"
import { API_KEYS, Secrets } from "../secrets"
import { cliName, makeClis } from "../cli/index"
import { desktopCli, desktopStatus, installDesktop } from "#server/computer/desktop"
import { MeetingBot } from "../meetings/bot"
import { writingNotes } from "../meetings/generate"
import { askForUpdate, makeUpdateLater, serverUpdate, serverVersion } from "#server/server-mode/server-version"
import { installedApps } from "#server/computer/installed-apps"
import { checkFolder, Computers } from "#server/computer/computer"
import { isZorel } from "#server/computer/desktop-apps"
import { channelAgent, newPairingCode, pairingCode, TELEGRAM_AGENT, TELEGRAM_KEY, telegramUsers, unpairTelegram } from "#server/telegram/telegram"
import { Accounts, answerable } from "#server/accounts/accounts"
import { Actor } from "#server/access/access"
import { Actions, Audit } from "#server/access/audit"
import { FAILOVER_KEY, MAX_AUTOMATIC_KEY, MAX_OPEN_TASKS_KEY, parseFailover, readLimits, Runtime, SESSION_MAX_CONTEXT_KEY } from "../runtime"
import { permissionsOf } from "#server/access/permissions"
import { profileOf, saveProfile, toContract } from "#server/routines/time-profile"
import { Tools } from "#server/connectors/tools"
import { notFound, } from "./route-helpers"
import { billingOf } from "#server/accounts/pricing"
import { clean, measure } from "#server/storage/storage"
import { Workspace } from "#server/workspace/workspace"
import { projectFor } from "#server/memory/chat"
import { osCommand } from "#server/workspace/fs-ops"
import { cpus, totalmem } from "node:os"
import { type Proc, Procs, subtree } from "#server/workspace/procs"
import { sharedRun, staysRunning } from "#server/lib/scoped-run"
import { serversUnder, Terminals } from "#server/workspace/terminals"
import { badRequest, skillAgents, ownedBy } from "./shared"

// The failover terms warning (§6.1) is accepted once and remembered here.
export const FAILOVER_TERMS = "failover_terms_accepted_at"

export const MEMORY_MODEL = "memoryModel" // "" (automatic) or a model id: see Preferences

// The four numeric limits come from readLimits (the LIMITS table), so this lists each one once, there.
export const preferencesOf = (store: Repository) =>
  Effect.map(Effect.all([store.preference(FAILOVER_TERMS), store.preference("paused"), store.preference("nativeSkills"), store.preference(MEMORY_MODEL), profileOf(store), store.preference(FAILOVER_KEY), readLimits(store)]), ([v, p, n, mm, time, failover, limits]) => ({
    timeProfile: toContract(time),
    failover: parseFailover(failover),
    memoryModel: mm ?? "",
    failoverTermsAcceptedAt: v ? Number(v) : null,
    paused: p === "1",
    nativeSkills: n === "1",
    ...limits
  }))

// CPU and memory of a set of processes (each counted once).
export const useOf = (pids: Iterable<number>, procs: ReadonlyArray<Proc>, cpu: ReadonlyMap<number, number>) => {
  const seen = new Set(pids)
  let c = 0
  let m = 0
  for (const p of procs) {
    if (!seen.has(p.pid)) continue
    c += cpu.get(p.pid) ?? 0
    m += p.rss
  }
  return { cpu: Math.round(c * 10) / 10, memory: m }
}

export const Settings = HttpApiBuilder.group(Api, "settings", (h) =>
  Effect.gen(function* () {
    const secrets = yield* Secrets
    const accounts = yield* Accounts
    const store = yield* Store
    const audit = yield* Audit
    const runtime = yield* Runtime
    const released = yield* serverVersion()
    const bot = yield* MeetingBot
    const version = Effect.gen(function* () {
      const update = yield* onHere(serverUpdate(dataDir))
      if (!update) return yield* released
      const me = (yield* Actor).id
      const calls = bot.live()
      const mine = yield* Effect.forEach(calls.filter((c) => c.personId === me), (c) => store.meeting(c.meetingId))
      return { ...(yield* released), update, waiting: later.waiting(), recording: { count: calls.length, titles: mine.flatMap((m) => (m ? [m.title] : [])) } }
    })
    const computers = yield* Computers
    const telegramStatus = Effect.gen(function* () {
      const users = yield* telegramUsers.pipe(Effect.provideService(Store, store))
      const chosen = yield* store.preference(TELEGRAM_AGENT)
      const agent = yield* channelAgent(store, chosen)
      return { tokenSet: !!secrets.get(TELEGRAM_KEY), fromEnv: secrets.fromEnv(TELEGRAM_KEY), users: users.length, agentId: agent?.id ?? null, chosen: !!agent && agent.id === chosen, pairing: (yield* Actor).role === "member" ? null : (pairingCode() ?? null) } // whoever types the code becomes the paired person
    })
    const { hub } = yield* Tools
    const workspace = yield* Workspace
    const system = yield* Procs
    const shells = yield* Terminals
    // The folder of every chat (a worktree, the project's, or its own), servers found under them in one pass; then
    // CPU and memory of Zorel's whole tree (procs.ts), split by part. Root: the desktop app when it started the
    // server (ZOREL_PARENT_PID), else the server.
    const processes = Effect.gen(function* () {
      const projects = yield* store.projects()
      const folders = new Map<string, { chatIds: string[]; projectId: string | null }>() // folder → the chats working in it
      const chatFolder = new Map<string, string>()
      for (const chat of yield* store.chats()) {
        const folder = workspace.cwdOf(chat.id, projectFor(chat, projects.find((p) => p.id === chat.projectId)))
        const f = folders.get(folder) ?? { chatIds: [], projectId: chat.projectId }
        f.chatIds.push(chat.id)
        folders.set(folder, f)
        chatFolder.set(chat.id, folder)
      }
      const { procs, cpu } = yield* system.sample
      const tree = (pid: number | undefined) => (pid ? subtree(procs, pid) : [])
      const owned = ownedBy(runtime, shells, chatFolder)
      const inside = new Set([...owned.keys()].flatMap((pid) => tree(pid)))
      const found = yield* Effect.provideService(serversUnder(owned, procs), Procs, system)
      const servers = found.map(({ root, ...s }) => ({ ...s, ...folders.get(root)!, folder: root, nested: inside.has(s.pid), ...useOf(tree(s.pid), procs, cpu) }))
      const terminals = shells.live(procs).map(({ pid, ...t }) => ({ ...t, ...useOf(tree(pid), procs, cpu) }))
      const sessions = runtime.liveSessions().map(({ pid, ...s }) => ({ ...s, ...useOf(tree(pid), procs, cpu) }))
      const mcp = yield* store.unscopedMcpServers()
      const connections = hub.connected().flatMap((id) => mcp.filter((s) => s.id === id).map((s) => ({ id: s.id, name: s.ownerId === null ? s.name : "Personal connector", local: !s.url, ...useOf(tree(hub.pidOf(id)), procs, cpu) }))) // a person's own connector is not named to an admin reading processes
      // The whole of Zorel, and its parts: each process counted in the first part that claims it.
      const parent = Number(process.env.ZOREL_PARENT_PID)
      const all = tree(parent && procs.some((p) => p.pid === parent) ? parent : process.pid)
      const serverTree = new Set(tree(process.pid))
      const claimed = new Set<number>()
      const part = (pids: Iterable<number>) => {
        const own = [...pids].filter((p) => !claimed.has(p))
        for (const p of own) claimed.add(p)
        return useOf(own, procs, cpu)
      }
      const agents = part(runtime.liveSessions().flatMap((s) => tree(s.pid)))
      const inShells = part(shells.live().flatMap((t) => tree(t.pid)))
      const conns = part(hub.connected().flatMap((id) => tree(hub.pidOf(id))))
      const server = part([process.pid])
      const other = part([...serverTree])
      const app = part(all) // the desktop app's own processes (window, GPU, the agents' browser views)
      return {
        servers, terminals, sessions, connections,
        usage: {
          ...useOf(all, procs, cpu), cores: cpus().length, totalMemory: totalmem(),
          parts: [
            { id: "app" as const, ...app }, { id: "server" as const, ...server }, { id: "agents" as const, ...agents },
            { id: "terminals" as const, ...inShells }, { id: "connections" as const, ...conns }, { id: "other" as const, ...other }
          ]
        }
      }
    })
    const dataDir = yield* DataDir
    // The last 24 hours of Zorel's use (Settings › Processes' chart): a sample every 5 minutes, kept in
    // usage-history.json so a restart doesn't lose the day.
    const historyFile = join(dataDir, "usage-history.json")
    let history: ReadonlyArray<UsageSample> = (() => {
      try {
        const saved: unknown = JSON.parse(readFileSync(historyFile, "utf8"))
        return Array.isArray(saved) ? saved.filter((s): s is UsageSample => typeof s?.at === "number" && typeof s?.memory === "number") : []
      } catch {
        return [] // none yet, or unreadable: the day starts now
      }
    })()
    // Keeping the sample is a side effect (memory and a file write), so it runs inside Effect.sync, not as a map's value.
    const sampleUse = Effect.all([processes, accounts.list]).pipe(
      Effect.flatMap(([{ usage }, all]) =>
        Effect.sync(() => {
          const at = Date.now()
          const limits = all.flatMap((a) => (a.usage?.windows ?? []).map((w) => ({ account: a.id, window: w.id, used: w.usedPercent })))
          history = [...history.filter((s) => at - s.at < 24 * 60 * 60 * 1000), { at, cpu: usage.cpu, memory: usage.memory, parts: usage.parts, limits }]
          writeFileSync(historyFile, JSON.stringify(history))
        })
      ),
      Effect.catchCause((c) => Effect.logWarning("usage sample failed", String(c)))
    )
    // In the layer's scope: closing the server stops the samples before the database they read closes.
    yield* Effect.forkScoped(Effect.repeat(sampleUse, Schedule.spaced("5 minutes")))
    // Programs, files and downloads, for what runs on this computer.
    const platform = yield* Effect.context<ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | HttpClient.HttpClient>()
    const onHere = Effect.provide(platform)
    const later = yield* makeUpdateLater(() => bot.live().length > 0 || writingNotes(), onHere(askForUpdate(dataDir)))
    const storageReport = Effect.gen(function* () {
      const [projects, chats, messages] = yield* Effect.all([store.projects(), store.chats(), store.messageCounts()])
      return yield* onHere(measure(dataDir, { projects, chats, messages }, store))
    })
    const clis = yield* makeClis
    const stays = yield* staysRunning
    const desktopInstall = yield* sharedRun(installDesktop)
    return h
      .handle("audit", ({ query }) => audit.list(query))
      .handle("storage", () => storageReport)
      .handle("processes", () => processes)
      .handle("processHistory", () => Effect.succeed(history))
      // Only a pid found listening inside a chat's folder can be stopped (never an arbitrary process).
      .handle("stopProcess", ({ params }) =>
        Effect.flatMap(processes, (p) => (p.servers.some((s) => s.pid === params.pid) ? Effect.sync(() => void process.kill(params.pid, "SIGTERM")) : notFound()))
      )
      .handle("closeSession", ({ params }) => runtime.closeSession(params.key))
      .handle("closeConnection", ({ params }) => hub.close(params.id))
      .handle("cleanStorage", ({ params }) =>
        Effect.gen(function* () {
          // Goes on if the screen closes: what it freed is then in the activity log too.
          yield* stays(
            Effect.flatMap(onHere(clean(dataDir, params.id, store)), (freed) => audit.record(Actions.storageCleaned, { target: { id: params.id, name: params.id }, after: { ...freed } }))
          )
          return yield* storageReport
        })
      )
      .handle("models", () =>
        Effect.map(Effect.all([Effect.flatMap(accounts.cliModels, (cli) => listModels(secrets, cli)), accounts.list], { concurrency: "unbounded" }), ([models, all]) => answerable(models, all)))
      .handle("usage", ({ query }) => Effect.map(store.usage(Date.now() - USAGE_DAYS * 86_400_000, query.offset), (rows) => rows.map((r) => ({ ...r, billing: billingOf(r.model) }))))
      .handle("topTurns", ({ query }) =>
        Effect.map(store.topTurns(query.since), (rows) => rows.map((r) => ({ ...r, cost: r.cost ?? 0, billing: billingOf(r.model) })))
      )
      .handle("preferences", () => preferencesOf(store))
      // Skills on this computer, with which ones the agents use; a pick must be one the scan found.
      .handle("fileSkills", () => Effect.map(store.preference("fileSkills"), (pref) => fileSkillsWith(pref)))
      .handle("pickFileSkill", ({ payload }) =>
        Effect.gen(function* () {
          if (!discovered().some((s) => s.path === payload.path)) return yield* notFound()
          const now = new Map(pickedEntries(yield* store.preference("fileSkills")).map((e) => [e.path, e.agents]))
          const only = payload.agents === undefined ? undefined : yield* skillAgents(store, payload.agents)
          if (payload.agents !== undefined && !only) return yield* badRequest()
          // Picking again keeps the agents it already had unless new ones come with it.
          if (payload.enabled) now.set(payload.path, only ?? now.get(payload.path) ?? [])
          else now.delete(payload.path)
          const pref = serializePicks([...now].map(([path, agents]) => ({ path, agents })))
          yield* store.setPreference("fileSkills", pref)
          return fileSkillsWith(pref)
        })
      )
      .handle("pause", ({ payload }) => runtime.setPaused(payload.paused))
      // The harnesses' own skills on or off (the next session of each chat picks it up).
      .handle("nativeSkills", ({ payload }) => Effect.andThen(store.setPreference("nativeSkills", payload.enabled ? "1" : "0"), preferencesOf(store)))
      .handle("timeProfile", ({ payload }) =>
        Effect.gen(function* () {
          if (!(yield* saveProfile(store, payload))) return yield* Effect.fail(new HttpApiError.BadRequest())
          return yield* preferencesOf(store)
        })
      )
      .handle("memoryModel", ({ payload }) => Effect.andThen(store.setPreference(MEMORY_MODEL, payload.model), preferencesOf(store)))
      .handle("maxRunning", ({ payload }) => Effect.andThen(runtime.setMaxRunning(payload.value), preferencesOf(store)))
      .handle("maxPerChat", ({ payload }) => Effect.andThen(runtime.setMaxPerChat(payload.value), preferencesOf(store)))
      // The payload schema checks the value (400 outside it); both readers take the stored text at the next run or turn.
      .handle("maxOpenTasks", ({ payload }) => Effect.andThen(store.setPreference(MAX_OPEN_TASKS_KEY, String(payload.value)), preferencesOf(store)))
      .handle("maxAutomatic", ({ payload }) => Effect.andThen(store.setPreference(MAX_AUTOMATIC_KEY, String(payload.value)), preferencesOf(store)))
      .handle("sessionMaxContext", ({ payload }) => Effect.andThen(store.setPreference(SESSION_MAX_CONTEXT_KEY, String(payload.value)), preferencesOf(store)))
      .handle("failover", ({ payload }) => Effect.andThen(store.setPreference(FAILOVER_KEY, JSON.stringify(payload.failover)), preferencesOf(store)))
      .handle("acceptFailoverTerms", () =>
        Effect.andThen(
          store.setPreference(FAILOVER_TERMS, String(Date.now())).pipe(Effect.tap(() => audit.record(Actions.failoverTermsAccepted, { target: { id: FAILOVER_TERMS, name: "Failover" } }))),
          preferencesOf(store)
        )
      )
      .handle("computer", () => computers.status(true))
      .handle("computerState", ({ params }) => Effect.flatMap(store.agent(params.id), (a) => (a ? computers.state(a.id) : notFound())))
      .handle("computerStart", ({ params }) =>
        Effect.gen(function* () {
          const a = yield* store.agent(params.id)
          if (!a) return yield* notFound()
          // Outside any chat: only the folders lent to it (each checked), read-only when it works at "ask".
          const p = permissionsOf(a)
          const lents = (p.lent ?? []).filter((path) => !checkFolder(path, { dataDir })).map((path) => ({ path, readOnly: a.access === "ask" }))
          yield* computers.start({ agentId: a.id, lents })
          return yield* computers.state(a.id)
        })
      )
      .handle("computerRestart", ({ params }) =>
        Effect.gen(function* () {
          const a = yield* store.agent(params.id)
          if (!a) return yield* notFound()
          yield* stays(computers.restart(a.id)).pipe(Effect.catch((e) => Effect.logWarning("restarting an agent's computer failed", { agentId: a.id, cause: e.message })))
          return yield* computers.state(a.id)
        })
      )
      .handle("computerOpen", ({ params }) =>
        Effect.gen(function* () {
          const a = yield* store.agent(params.id)
          if (!a) return yield* notFound()
          const folder = yield* Effect.orDie(computers.workFolder(a.id))
          yield* Effect.sync(() => Bun.spawn(osCommand("open", folder), { stdout: "ignore", stderr: "ignore", windowsHide: true } as never))
        })
      )
      .handle("eraseComputer", ({ params }) =>
        stays(Effect.orDie(computers.erase(params.id))).pipe(Effect.tap(() => audit.record(Actions.computerErased, { target: { id: params.id, name: params.id } })))
      )
      .handle("desktop", () => onHere(desktopStatus(dataDir)))
      .handle("installDesktop", () =>
        onHere(desktopInstall(dataDir)).pipe(
          Effect.mapError((e) => new DesktopInstallFailed({ message: e.message })),
          Effect.andThen(desktopStatus(dataDir)),
          onHere,
          Effect.tap(() => audit.record(Actions.desktopInstalled, { target: { id: "agent-desktop", name: "agent-desktop" } }))
        )
      )
      .handle("serverVersion", () => version)
      .handle("updateServer", ({ query: { when = "now" } }) =>
        Effect.gen(function* () {
          const { current, latest } = yield* released
          if (when !== "after_calls") yield* later.cancel
          if (when === "cancel") return yield* version
          // Without the update service there is nothing to wait for either.
          const asked = when === "now" ? yield* onHere(askForUpdate(dataDir)) : (yield* onHere(serverUpdate(dataDir))) ? yield* Effect.as(later.start, true) : false
          if (asked) yield* audit.record(Actions.serverUpdateAsked, { target: { id: "server", name: `${current ?? "?"} → ${latest ?? "?"}` } })
          return yield* version
        })
      )
      .handle("cliStatus", ({ query }) => clis.states(query.fresh === "1"))
      .handle("cliInstalling", () => clis.installing)
      .handle("installCli", ({ params }) =>
        clis.install(params.id).pipe(
          Effect.mapError((e) => new CliInstallFailed({ message: e.message })),
          Effect.andThen(accounts.forgetCliModels),
          Effect.tap(() => audit.record(Actions.cliInstalled, { target: { id: params.id, name: cliName(params.id) } }))
        )
      )
      // macOS: opens System Settings with agent-desktop's guide to the Accessibility permission.
      .handle("desktopGuide", () => Effect.asVoid(onHere(desktopCli(dataDir)(["permissions", "--guide"], "15 seconds"))))
      // The apps open now (to pick from), never Zorel itself.
      .handle("installedApps", () => Effect.sync(() => installedApps()))
      .handle("desktopRunning", () =>
        onHere(desktopCli(dataDir)(["list-apps"], "20 seconds")).pipe(
          Effect.map((r) => [...new Set(((r.data?.apps ?? []) as Array<{ name?: string; presentation?: string }>).filter((a) => a.presentation === "foreground" && a.name && !isZorel(a.name)).map((a) => a.name!))].sort())
        )
      )
      .handle("telegram", () => telegramStatus)
      .handle("telegramPair", () => Effect.map(Actor, (me) => newPairingCode(me.id)).pipe(Effect.andThen(telegramStatus)))
      .handle("telegramUnpair", () => unpairTelegram.pipe(Effect.provideService(Store, store), Effect.andThen(telegramStatus)))
      .handle("telegramAgent", ({ payload }) =>
        Effect.gen(function* () {
          const a = yield* store.agent(payload.agentId)
          if (!a || !isTeammate(a)) return yield* notFound() // a teammate answers the channel: picking it puts it there
          yield* store.setPreference(TELEGRAM_AGENT, a.id)
          return yield* telegramStatus
        })
      )
      .handle("keys", () => Effect.sync(() => API_KEYS.map((name) => ({ name, set: !!secrets.get(name), fromEnv: secrets.fromEnv(name) }))))
      // The value never reaches the audit log: only which key was set or cleared.
      .handle("setKey", ({ params, payload }) =>
        (API_KEYS as ReadonlyArray<string>).includes(params.name)
          ? secrets.set(params.name, payload.value.trim()).pipe(
              Effect.tap(() => audit.record(payload.value.trim() ? Actions.apiKeySet : Actions.apiKeyCleared, { target: { id: params.name, name: params.name } }))
            )
          : notFound()
      )
  })
)

// Every skill found on this computer, with whether the agents use it.
export const fileSkillsWith = (pref: string | undefined) => {
  const on = new Map(pickedEntries(pref).map((e) => [e.path, e.agents]))
  return discovered().map((s) => ({ path: s.path, name: s.name, description: s.description, source: s.source, ...(s.plugin && { plugin: s.plugin }), enabled: on.has(s.path), agents: on.get(s.path) ?? [] }))
}
