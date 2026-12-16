import { Api, LastAgent, TeamHandleTaken, TeamInvalid, isTeammate } from "@zorel/contracts"
import { Effect, Semaphore } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { DataDir } from "../chat.ts"
import { Store, type Repository } from "../db.ts"
import { checkFolder, computersFor } from "../computer.ts"
import { Actor, mayGiveFull } from "../access.ts"
import { Actions, Audit, changed } from "../audit.ts"
import { Runtime } from "../runtime.ts"
import { effectiveAccess, INSTALLER } from "../team.ts"
import { draftAgents, improveInstructions } from "../agent-draft.ts"
import { handleClash, invalidMembers, teamHandle } from "../agent-teams.ts"
import { notFound, projectOk, seen, visibleChats } from "../route-helpers.ts"
import { found } from "./shared.ts"

// The person's last agent can't go (archived or deleted): every chat needs one to answer. One check at a time, so two
// windows removing the last two can't both pass.
export const agentGuard = Semaphore.makeUnsafe(1)

export const keepsAnAgent = (store: Repository, goingId: string) =>
  Effect.flatMap(store.agents(), (all) => (all.some((a) => isTeammate(a) && a.id !== goingId) ? Effect.void : Effect.fail(new LastAgent())))

// Folders lent to an agent's computer: each one a folder that may be lent (inside home, not hidden or Zorel's own).
export const lentOk = (paths: ReadonlyArray<string> | undefined) =>
  Effect.gen(function* () {
    const dataDir = yield* DataDir
    for (const path of paths ?? []) {
      const why = checkFolder(path, { dataDir })
      if (why) return yield* new TeamInvalid({ message: `${path}: ${why}` })
    }
  })

// HACK: dev only, remove after 2027-01 (spec 042). The built-in agent "Zorel" is gone: a home made before keeps its
// row. It goes at startup with its direct chats (only it in them); other chats just lose its id. No migration (dev rule:
// big changes may start clean); removeAgent already takes its memories and pages and drops it from projects.
export const dropZorel = (store: Repository, runtime: { readonly release: (chatId: string) => Effect.Effect<void> }) =>
  Effect.gen(function* () {
    const gone = (yield* store.agents()).filter((a) => (a.builtin as string | null | undefined) === "zorel") // a row from an older version: no longer in the contract
    if (!gone.length) return
    const ids = new Set(gone.map((a) => a.id))
    for (const chat of yield* store.chats()) {
      if (!chat.agentIds.some((id) => ids.has(id))) continue
      const rest = chat.agentIds.filter((id) => !ids.has(id))
      if (rest.length) yield* store.updateChat(chat.id, { agentIds: rest })
      else yield* store.removeChat(chat.id).pipe(Effect.andThen(runtime.release(chat.id)))
    }
    for (const a of gone) yield* store.removeAgent(a.id)
    yield* Effect.logInfo("removed the old built-in Zorel agent", { agents: gone.length })
  })

const isFull = (a: Parameters<typeof effectiveAccess>[0]) => effectiveAccess(a) === "full"
export const AGENT_FIELDS = ["name", "title", "description", "instructions", "model", "accountId", "effort", "failover", "access", "permissions", "archivedAt", "tokenBudget", "budgetPeriod", "replyTokens", "memory", "knowledge", "color"] as const

export const Agents = HttpApiBuilder.group(Api, "agents", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const audit = yield* Audit
    const dataDir = yield* DataDir
    // Teams (spec 010). An agent's name must not take a team's handle, and the teams it joins must be able to hold it.
    const agentTeamsOk = (agent: { id?: string }, name: string | undefined, teamIds: ReadonlyArray<string> | undefined) =>
      Effect.gen(function* () {
        const teams = yield* store.teams()
        // Agents may share a name (as before); a team's handle is taken.
        const clash = name === undefined ? undefined : handleClash(teamHandle(name), agent, { agents: [], teams })
        if (clash) return yield* new TeamHandleTaken({ message: clash })
        for (const id of teamIds ?? []) {
          const team = teams.find((t) => t.id === id)
          if (!team) return yield* notFound()
        }
      })
    // A team's name and members, checked before it is saved. self: the team being changed.
    const teamOk = (team: { projectId: string | null; id?: string }, name: string | undefined, agentIds: ReadonlyArray<string> | undefined) =>
      Effect.gen(function* () {
        const [agents, teams] = [yield* store.agents(), yield* store.teams()]
        const clash = name === undefined ? undefined : handleClash(teamHandle(name), team, { agents, teams })
        if (clash) return yield* new TeamHandleTaken({ message: clash })
        const invalid = agentIds && invalidMembers(agentIds, agents)
        if (invalid) return yield* new TeamInvalid({ message: invalid })
      })
    const teamById = (id: string) => Effect.map(store.teams(), (ts) => ts.find((t) => t.id === id))
    yield* dropZorel(store, runtime)
    return h
      .handle("list", () => store.agents()) // agents belong to the workspace (spec 041)
      .handle("teams", () => store.teams())
      .handle("createTeam", ({ payload }) =>
        Effect.gen(function* () {
          if (!(yield* projectOk(store, payload.projectId))) return yield* notFound()
          yield* teamOk({ projectId: payload.projectId }, payload.name, payload.agentIds)
          const team = (yield* teamById(yield* store.createTeam(payload)))!
          yield* audit.record(Actions.teamCreated, { target: team, after: { name: team.name, members: team.agentIds.length } })
          return team
        })
      )
      .handle("updateTeam", ({ params, payload }) =>
        Effect.gen(function* () {
          const before = yield* teamById(params.id)
          if (!before) return yield* notFound()
          yield* teamOk({ projectId: before.projectId, id: before.id }, payload.name, payload.agentIds)
          yield* store.updateTeam(before.id, payload)
          const after = (yield* teamById(before.id))!
          yield* audit.record(Actions.teamUpdated, { target: after, ...changed(before, after, ["name", "agentIds"] as const) })
          return after
        })
      )
      .handle("removeTeam", ({ params }) =>
        Effect.gen(function* () {
          const team = yield* teamById(params.id)
          yield* store.removeTeam(params.id)
          if (team) yield* audit.record(Actions.teamDeleted, { target: team })
        })
      )
      .handle("create", ({ payload }) =>
        Effect.gen(function* () {
          const { teamIds, ...input } = payload
          yield* mayGiveFull(isFull({ access: payload.access ?? "workspace", permissions: payload.permissions }))
          yield* agentTeamsOk({}, payload.name, teamIds)
          yield* lentOk(payload.permissions?.lent)
          const a = yield* store.createAgent(input)
          if (teamIds) yield* store.setAgentTeams(a.id, teamIds)
          yield* audit.record(Actions.agentCreated, { target: a, after: { name: a.name, model: a.model, access: a.access } })
          return a
        })
      )
      .handle("update", ({ params, payload }) =>
        Effect.gen(function* () {
          const before = yield* store.agent(params.id)
          // "archived" is a switch; the row keeps when (null: not archived). Archiving again keeps the first time.
          const { archived, teamIds, ...rest } = payload
          if (before) yield* mayGiveFull(isFull({ access: rest.access ?? before.access, permissions: rest.permissions ?? before.permissions }), isFull(before))
          yield* lentOk(payload.permissions?.lent)
          if (before) yield* agentTeamsOk({ id: before.id }, rest.name, teamIds)
          const archivedAt = archived === undefined ? undefined : archived ? (before?.archivedAt ?? Date.now()) : null
          const save = found(store.updateAgent(params.id, { ...rest, ...(archivedAt !== undefined && { archivedAt }) }))
          const after = yield* (archived && !before?.archivedAt ? agentGuard.withPermits(1)(Effect.andThen(keepsAnAgent(store, params.id), save)) : save)
          if (teamIds) yield* store.setAgentTeams(after.id, teamIds)
          if (before) yield* audit.record(Actions.agentUpdated, { target: after, ...changed(before, after, AGENT_FIELDS) })
          // Archived: its computers stop (their files stay for a restore).
          if (archived) yield* Effect.tryPromise(() => computersFor(dataDir).stopAgent(params.id)).pipe(Effect.catch((e) => Effect.logWarning("stopping an archived agent's computer failed", { agentId: params.id, cause: String(e.cause ?? e) })))
          return after
        })
      )
      // Spec 042: a draft of new agents from the person's words; stateless, nothing saved.
      .handle("improveInstructions", ({ payload }) => improveInstructions(payload))
      .handle("draft", ({ payload }) =>
        Effect.gen(function* () {
          if (!(yield* projectOk(store, payload.projectId ?? null))) return yield* notFound()
          return yield* draftAgents(store, payload)
        })
      )
      // Zorel's Installer (spec 017; admins only on a team server, server-routes.ts): a chat of its own with it. An
      // existing one gets the current instructions.
      .handle("installer", ({ payload }) =>
        Effect.gen(function* () {
          const found = (yield* store.agents()).find((a) => a.builtin === "installer")
          const existing = found && found.instructions !== INSTALLER.instructions ? yield* store.updateAgent(found.id, { instructions: INSTALLER.instructions, description: INSTALLER.description }, "Zorel") : found
          const installer = existing ?? (yield* store.createAgent({ name: INSTALLER.name, title: INSTALLER.title, description: INSTALLER.description, instructions: INSTALLER.instructions, model: payload.model, access: INSTALLER.access, builtin: "installer" }))
          if (!existing) yield* audit.record(Actions.agentCreated, { target: installer, after: { name: installer.name, model: installer.model, access: installer.access } })
          const chat = yield* store.createChat({ projectId: null, agentIds: [installer.id], model: payload.model, ownerId: (yield* Actor).id })
          return (yield* store.updateChat(chat.id, { title: "Install Zorel on another computer" }))!
        })
      )
      .handle("runs", ({ params }) => Effect.flatMap(store.agent(params.id), (a) => (a ? Effect.flatMap(visibleChats, (ids) => store.agentRuns(a.id, ids)) : notFound())))
      .handle("versions", ({ params }) =>
        Effect.flatMap(store.agent(params.id), (a) => (a ? Effect.map(store.agentVersions(a.id), (vs) => vs.map(({ agentId: _, ...v }) => v)) : notFound()))
      )
      // A past profile becomes the current one (recorded as a new version; nothing is lost).
      .handle("restore", ({ params }) =>
        Effect.gen(function* () {
          const before = yield* store.agent(params.id)
          const v = before && (yield* store.agentVersions(before.id)).find((x) => x.n === params.n)
          if (!before || !v) return yield* notFound()
          yield* mayGiveFull(isFull({ access: v.profile.access, permissions: v.profile.permissions ?? before.permissions }), isFull(before))
          const after = yield* found(store.updateAgent(before.id, v.profile))
          yield* audit.record(Actions.agentUpdated, { target: after, ...changed(before, after, AGENT_FIELDS), reason: `restored version ${v.n}` })
          return after
        })
      )
      .handle("remove", ({ params }) =>
        Effect.gen(function* () {
          const agent = yield* store.agent(params.id)
          yield* agentGuard.withPermits(1)(Effect.andThen(keepsAnAgent(store, params.id), store.removeAgent(params.id)))
          if (agent) yield* audit.record(Actions.agentDeleted, { target: agent })
        })
      )
  })
)
