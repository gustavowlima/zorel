// What the HttpApi handlers of every group share (main.ts, suggestions.ts, agenda-routes.ts).
import { Effect } from "effect"
import { HttpApiError } from "effect/http-api"
import { Actor } from "./access.ts"
import { type Repository, Store } from "./db.ts"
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

// A chat's agents: they exist and are global or from the same project.
export const validAgents = (store: Repository, agentIds: ReadonlyArray<string>, projectId: string | null) =>
  Effect.forEach(agentIds, store.agent).pipe(Effect.map((as) => as.every((a) => !!a && (a.projectId === null || a.projectId === projectId))))
// Optional project that, if given, must exist.
export const projectOk = (store: Repository, projectId: string | null) => (projectId ? exists(store.project(projectId)) : Effect.succeed(true))
