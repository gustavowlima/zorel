// What the HttpApi handlers of every group share (main.ts, suggestions.ts, agenda-routes.ts).
import { Effect } from "effect"
import { HttpApiError } from "effect/http-api"
import { Actor } from "./access.ts"
import { type Repository, Store } from "./db.ts"
import { crewOf } from "./agent-teams.ts"
import { viewerScope } from "./visibility.ts"

export const notFound = () => Effect.fail(new HttpApiError.NotFound())
export const exists = <A>(e: Effect.Effect<A | undefined>) => Effect.map(e, (a) => a !== undefined)

// What the request's person may see (visibility.ts); locally the one owner sees everything.
export const seen = Effect.gen(function* () {
  return yield* viewerScope(yield* Actor)
})
// The routines whose chats the person sees (their runs, the week, the day's brief).
export const visibleRoutines = Effect.gen(function* () {
  const store = yield* Store
  const v = yield* seen
  const shown = new Set((yield* store.chatAccessAll()).filter((c) => v.chat(c)).map((c) => c.id))
  return new Set((yield* store.routines()).filter((r) => shown.has(r.chatId)).map((r) => r.id))
})

// A project's crew (spec 041): the agents it adds and the members of its teams. Outside a project: none.
export const crewIds = (store: Repository, projectId: string | null) =>
  Effect.gen(function* () {
    const project = projectId ? yield* store.project(projectId) : undefined
    return project ? crewOf(project, yield* store.teams()) : []
  })

// A chat's agents (spec 041): they exist; in a project each is in its crew. Outside a project any agent
// may be put in a channel: being added there is what makes it a member.
export const validAgents = (store: Repository, agentIds: ReadonlyArray<string>, projectId: string | null) =>
  Effect.gen(function* () {
    const crew = projectId ? yield* crewIds(store, projectId) : undefined
    const as = yield* Effect.forEach(agentIds, store.agent)
    return as.every((a) => !!a && (crew === undefined || crew.includes(a.id)))
  })
// Optional project that, if given, must exist.
export const projectOk = (store: Repository, projectId: string | null) => (projectId ? exists(store.project(projectId)) : Effect.succeed(true))
