import { Api, LastAgent, TeamHandleTaken, TeamInvalid, isTeammate } from "@zorel/contracts"
import { Effect, Semaphore } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { DataDir } from "../chat.ts"
import { Store, type Repository } from "../db.ts"
import { checkFolder, computersFor } from "../computer.ts"
import { Actor } from "../access.ts"
import { Actions, Audit, changed } from "../audit.ts"
import { Runtime } from "../runtime.ts"
import { INSTALLER, ZOREL, zorelModel } from "../team.ts"
import { handleClash, holds, invalidMembers, teamHandle } from "../agent-teams.ts"
import { notFound, projectOk, seen } from "../route-helpers.ts"
import { found } from "./shared.ts"

export const BUILDER_KEEP_MS = 60 * 60 * 1000 // a hidden Builder conversation (before Zorel, 2026-11-17) younger than this is someone's

export const ZOREL_PICKED = "zorelModelPicked" // preference: the person chose Zorel's model (the client's pick no longer applies)

export const ZOREL_EDITABLE = new Set(["model", "accountId", "effort"]) // all that changes on Zorel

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

export const AGENT_FIELDS = ["name", "title", "description", "instructions", "model", "accountId", "effort", "failover", "access", "permissions", "archivedAt", "monthlyTokens", "replyTokens", "memory", "knowledge", "color"] as const

export const Agents = HttpApiBuilder.group(Api, "agents", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const audit = yield* Audit
    const dataDir = yield* DataDir
    // Teams (spec 010). An agent's name must not take a team's handle, and the teams it joins must be able to hold it.
    const agentTeamsOk = (agent: { projectId: string | null; id?: string }, name: string | undefined, teamIds: ReadonlyArray<string> | undefined) =>
      Effect.gen(function* () {
        const teams = yield* store.teams()
        // Zorel's @zorel is taken everywhere; other agents may share a name (as before).
        const zorel = (yield* store.agents()).filter((a) => a.builtin === "zorel")
        const clash = name === undefined ? undefined : handleClash(teamHandle(name), agent, { agents: zorel, teams })
        if (clash) return yield* new TeamHandleTaken({ message: clash })
        for (const id of teamIds ?? []) {
          const team = teams.find((t) => t.id === id)
          if (!team) return yield* notFound()
          if (!holds(team, agent)) return yield* new TeamInvalid({ message: `The team ${team.name} belongs to another project.` })
        }
      })
    // A team's name and members, checked before it is saved. self: the team being changed.
    const teamOk = (team: { projectId: string | null; id?: string }, name: string | undefined, agentIds: ReadonlyArray<string> | undefined) =>
      Effect.gen(function* () {
        const [agents, teams] = [yield* store.agents(), yield* store.teams()]
        const clash = name === undefined ? undefined : handleClash(teamHandle(name), team, { agents, teams })
        if (clash) return yield* new TeamHandleTaken({ message: clash })
        const invalid = agentIds && invalidMembers(team, agentIds, agents)
        if (invalid) return yield* new TeamInvalid({ message: invalid })
      })
    const teamById = (id: string) => Effect.map(store.teams(), (ts) => ts.find((t) => t.id === id))
    // Zorel, the built-in teammate: always there (made when the server starts, and again if asked for), wearing Zorel's
    // current profile (it evolves with Zorel; not a person's edit to keep). model: the client's pick, taken while the
    // person hasn't chosen Zorel's model.
    const ensureZorel = (model?: string) =>
      Effect.gen(function* () {
        const profile = { name: ZOREL.name, title: ZOREL.title, description: ZOREL.description, instructions: ZOREL.instructions, access: ZOREL.access, permissions: ZOREL.permissions, knowledge: ZOREL.knowledge }
        const found = (yield* store.agents()).find((a) => a.builtin === "zorel")
        if (!found) {
          const made = yield* store.createAgent({ projectId: null, ...profile, model: model ?? zorelModel(), builtin: "zorel" }, "Zorel")
          yield* audit.record(Actions.agentCreated, { target: made, after: { name: made.name, model: made.model, access: made.access } })
          return made
        }
        const stale = found.instructions !== ZOREL.instructions || found.name !== ZOREL.name || found.description !== ZOREL.description || found.title !== ZOREL.title || found.access !== ZOREL.access || found.archivedAt !== null
        const newModel = model && model !== found.model && !(yield* store.preference(ZOREL_PICKED)) ? model : undefined
        if (!stale && !newModel) return found
        return (yield* store.updateAgent(found.id, { ...(stale && { ...profile, archivedAt: null }), ...(newModel && { model: newModel }) }, "Zorel"))!
      })
    yield* ensureZorel()
    return h
      .handle("list", () => Effect.flatMap(seen, (v) => Effect.map(store.agents(), (all) => all.filter((a) => a.projectId === null || v.project(a.projectId)))))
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
          if (!(yield* projectOk(store, payload.projectId))) return yield* notFound()
          const { teamIds, ...input } = payload
          yield* agentTeamsOk({ projectId: payload.projectId }, payload.name, teamIds)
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
          // Zorel: only its model, account and effort change; a model chosen here stays Zorel's from then on.
          if (before?.builtin === "zorel") {
            if (Object.entries(payload).some(([k, v]) => v !== undefined && !ZOREL_EDITABLE.has(k))) return yield* new HttpApiError.Forbidden()
            if (payload.model !== undefined) yield* store.setPreference(ZOREL_PICKED, "1")
          }
          // "archived" is a switch; the row keeps when (null: not archived). Archiving again keeps the first time.
          const { archived, teamIds, ...rest } = payload
          yield* lentOk(payload.permissions?.lent)
          if (before) yield* agentTeamsOk({ projectId: before.projectId, id: before.id }, rest.name, teamIds)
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
      // Zorel's direct chat with this person, in the project or General: the same one every time (it persists).
      .handle("builder", ({ payload }) =>
        Effect.gen(function* () {
          if (!(yield* projectOk(store, payload.projectId))) return yield* notFound()
          const zorel = yield* ensureZorel(payload.model)
          const me = (yield* Actor).id
          // The hidden Builder chats from before Zorel are tidied away (never one opened in the last hour).
          for (const old of yield* store.hiddenChats(payload.projectId, Date.now() - BUILDER_KEEP_MS)) yield* store.removeChat(old.id).pipe(Effect.andThen(runtime.release(old.id)))
          const owners = new Map((yield* store.chatAccessAll()).map((c) => [c.id, c.ownerId]))
          const routineChats = new Set((yield* store.routines()).map((r) => r.chatId)) // a routine's own chat is never the direct chat
          const direct = (yield* store.chats()).find((c) => c.projectId === payload.projectId && !c.parentId && c.agentIds.length === 1 && c.agentIds[0] === zorel.id && owners.get(c.id) === me && !routineChats.has(c.id))
          return direct ?? (yield* store.createChat({ projectId: payload.projectId, agentIds: [zorel.id], model: zorel.model, ownerId: me, title: ZOREL.name }))
        })
      )
      // Zorel's Installer (spec 017; admins only on a team server, server-routes.ts): a chat of its own with it. Like
      // Zorel, an existing one gets Zorel's current instructions.
      .handle("installer", ({ payload }) =>
        Effect.gen(function* () {
          const found = (yield* store.agents()).find((a) => a.builtin === "installer")
          const existing = found && found.instructions !== INSTALLER.instructions ? yield* store.updateAgent(found.id, { instructions: INSTALLER.instructions, description: INSTALLER.description }, "Zorel") : found
          const installer = existing ?? (yield* store.createAgent({ projectId: null, name: INSTALLER.name, title: INSTALLER.title, description: INSTALLER.description, instructions: INSTALLER.instructions, model: payload.model, access: INSTALLER.access, builtin: "installer" }))
          if (!existing) yield* audit.record(Actions.agentCreated, { target: installer, after: { name: installer.name, model: installer.model, access: installer.access } })
          const chat = yield* store.createChat({ projectId: null, agentIds: [installer.id], model: payload.model, ownerId: (yield* Actor).id })
          return (yield* store.updateChat(chat.id, { title: "Install Zorel on another computer" }))!
        })
      )
      .handle("runs", ({ params }) => Effect.flatMap(store.agent(params.id), (a) => (a ? store.agentRuns(a.id) : notFound())))
      .handle("versions", ({ params }) =>
        Effect.flatMap(store.agent(params.id), (a) => (a ? Effect.map(store.agentVersions(a.id), (vs) => vs.map(({ agentId: _, ...v }) => v)) : notFound()))
      )
      // A past profile becomes the current one (recorded as a new version; nothing is lost).
      .handle("restore", ({ params }) =>
        Effect.gen(function* () {
          const before = yield* store.agent(params.id)
          const v = before && (yield* store.agentVersions(before.id)).find((x) => x.n === params.n)
          if (!before || !v) return yield* notFound()
          if (before.builtin === "zorel") return yield* new HttpApiError.Forbidden() // its profile is Zorel's
          const after = yield* found(store.updateAgent(before.id, v.profile))
          yield* audit.record(Actions.agentUpdated, { target: after, ...changed(before, after, AGENT_FIELDS), reason: `restored version ${v.n}` })
          return after
        })
      )
      .handle("remove", ({ params }) =>
        Effect.gen(function* () {
          const agent = yield* store.agent(params.id)
          if (agent?.builtin === "zorel") return yield* new HttpApiError.Forbidden() // always there
          yield* agentGuard.withPermits(1)(Effect.andThen(keepsAnAgent(store, params.id), store.removeAgent(params.id)))
          if (agent) yield* audit.record(Actions.agentDeleted, { target: agent })
        })
      )
  })
)
