import { Api } from "@zorel/contracts"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { Store, type Repository } from "../db"
import { Actor, LOCAL_ACTOR } from "#server/access/access"
import { canonical } from "#server/lib/text"
import { notFound, scopeOk, seen } from "./route-helpers"
import { badRequest, skillAgents, found } from "./shared"

// The point a scope's facts hang off on the map: its project or its agent (none for what's about you).
export const ownerPoint = (store: Repository, scope: string) =>
  Effect.gen(function* () {
    const [kind, id = ""] = scope.split(":")
    const project = kind === "project" ? yield* store.project(id) : undefined
    const agent = kind === "agent" ? yield* store.agent(id) : undefined
    return project ? [{ id: project.id, name: project.name, type: "project" as const }] : agent ? [{ id: agent.id, name: agent.name, type: "agent" as const }] : []
  })

export const Memories = HttpApiBuilder.group(Api, "memories", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    return h
      .handle("list", () =>
        Effect.gen(function* () {
          const actor = yield* Actor
          const v = yield* seen
          return (yield* store.memories(actor.id)).filter((m) => !m.scope.startsWith("project:") || v.project(m.scope.slice(8)))
        })
      )
      // The map of one scope (and what's about you), or of every scope.
      .handle("map", ({ query }) =>
        Effect.gen(function* () {
          // ponytail: the map's points have no owner, so on a team server the personal ("user") scope stays off it;
          // a per-person map would need entities keyed by owner.
          const v = yield* seen
          const personal = (yield* Actor).id === LOCAL_ACTOR.id
          const visible = (s: string) => (s === "user" ? personal : !s.startsWith("project:") || v.project(s.slice(8)))
          const scopes = (query.scope ? [...new Set(["user", query.scope])] : [...new Set((yield* store.memories()).map((m) => m.scope))]).filter(visible)
          const shape = ({ memory_ids, ...p }: { id: string; scope: string; name: string; type: string; weight: number; facts: number; pending: number; memory_ids: string }) => ({ ...p, type: p.type as "project" | "agent" | "concept" | "subject", facts: Number(p.facts), pending: Number(p.pending ?? 0), memoryIds: memory_ids ? memory_ids.split(",") : [] })
          const own = (yield* store.entitiesIn(scopes)).map(shape)
          // A bridge brings its other end onto this map (drawn as another project's point).
          const bridges = yield* store.bridgesOf(own.map((p) => p.id))
          const across = bridges.others.length ? (yield* store.entitiesIn([...new Set(bridges.others.map((o) => o.scope))])).filter((p) => bridges.others.some((o) => o.id === p.id)).map(shape) : []
          const points = [...own, ...across.filter((p) => !own.some((o) => o.id === p.id))]
          return { points, links: [...(yield* store.linksAmong(own.map((p) => p.id))), ...bridges.links.map((l) => ({ ...l, rel: "", bridge: true }))] }
        })
      )
      // Written by the user: starts active. Duplicate: returns the existing one (held in the same words but for case,
      // accents and small words, the way addMemory compares). Held by a skill, or by someone else: refused.
      .handle("create", ({ payload }) =>
        Effect.gen(function* () {
          if (!(yield* scopeOk(store, payload.scope))) return yield* badRequest()
          if (payload.agents?.length && payload.kind !== "skill") return yield* badRequest() // only a skill is limited to agents
          const only = yield* skillAgents(store, payload.agents)
          if (!only) return yield* badRequest()
          const owner = (yield* Actor).id
          const added = yield* store.addMemory({ ...payload, agents: only, state: "active", origin: "manual", chatId: null, owner })
          // A fact written by hand hangs off its project's or agent's point on the map (what it's about: the next sleep).
          if (added && added.kind === "fact") yield* store.linkMemory(added.id, added.scope, { entities: [], relations: [] }, yield* ownerPoint(store, added.scope))
          if (added) return added
          const held = (yield* store.memories(owner)).find((m) => m.scope === payload.scope && m.kind === payload.kind && m.state === "active" && canonical(m.text) === canonical(payload.text))
          return held ?? (yield* new HttpApiError.Conflict())
        })
      )
      // Approving a proposed improvement applies it to the skill it replaces (the old text becomes a version).
      .handle("update", ({ params, payload }) =>
        Effect.gen(function* () {
          const before = yield* store.memory(params.id)
          if (payload.agents !== undefined && before && before.kind !== "skill") return yield* badRequest()
          const only = payload.agents === undefined ? undefined : yield* skillAgents(store, payload.agents)
          if (payload.agents !== undefined && !only) return yield* badRequest()
          if (before?.state === "pending" && before.replaces && payload.state === "active") {
            const applied = yield* store.applyImprovement(before.id, "you")
            if (applied) return applied
          }
          // Moved to another owner: one that exists (you, a project, a teammate); its old one keeps nothing of it.
          if (payload.scope !== undefined && before && payload.scope !== before.scope && !(yield* scopeOk(store, payload.scope))) return yield* badRequest()
          // Edited or moved into the words of another memory of the scope: refused, not a crash on the unique key.
          if (before && (payload.text !== undefined || payload.scope !== undefined) && (yield* store.textTaken(before.id, payload.scope ?? before.scope, payload.text ?? before.text))) return yield* new HttpApiError.Conflict()
          const { agents: _, ...rest } = payload
          const after = yield* found(store.updateMemory(params.id, { ...rest, agents: only }))
          // Undo of a correction (the chat's note, or forgetting it here): the fact it replaced comes back.
          if (payload.state === "forgotten" && before?.state === "active") yield* store.restoreReplaced(params.id)
          return after
        })
      )
      .handle("remove", ({ params }) =>
        Effect.gen(function* () {
          const m = yield* store.memory(params.id)
          if (!m) return yield* notFound()
          if (m.state !== "forgotten") return yield* new HttpApiError.Conflict() // forget it first
          yield* store.removeMemory(m.id)
        })
      )
      .handle("connect", ({ payload }) =>
        Effect.gen(function* () {
          const [a, b] = [yield* store.entity(payload.a), yield* store.entity(payload.b)]
          if (!a || !b || !(yield* scopeOk(store, a.scope)) || !(yield* scopeOk(store, b.scope))) return yield* notFound()
          if (a.scope === b.scope || a.scope === "user" || b.scope === "user") return yield* badRequest() // a bridge is between projects (yours is on every map)
          yield* store.connectEntities(a.id, b.id)
        })
      )
      .handle("disconnect", ({ payload }) =>
        Effect.gen(function* () {
          const [a, b] = [yield* store.entity(payload.a), yield* store.entity(payload.b)]
          if (!a || !b || !(yield* scopeOk(store, a.scope)) || !(yield* scopeOk(store, b.scope))) return yield* notFound()
          yield* store.disconnectEntities(a.id, b.id)
        })
      )
      .handle("versions", ({ params }) => Effect.flatMap(store.memory(params.id), (m) => (m ? store.memoryVersions(m.id) : notFound())))
      // An earlier text comes back (the current one is kept as a version too).
      .handle("restore", ({ params, payload }) =>
        Effect.gen(function* () {
          const v = yield* store.memoryVersion(payload.versionId)
          if (!v || v.memoryId !== params.id) return yield* notFound()
          const m = yield* store.memory(params.id)
          if (m && (yield* store.textTaken(m.id, m.scope, v.text))) return yield* new HttpApiError.Conflict()
          return yield* found(store.updateMemory(params.id, { title: v.title, text: v.text }))
        })
      )
  })
)
