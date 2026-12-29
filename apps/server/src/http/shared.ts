import { type Api, isTeammate } from "@zorel/contracts"
import { Effect } from "effect"
import { type HttpApi, type HttpApiEndpoint, HttpApiError, type HttpApiGroup } from "effect/http-api"
import type { Repository } from "../db"
import type { RuntimeService } from "../runtime"
import { notFound } from "../route-helpers"
import type { Terminals } from "#server/workspace/terminals"
import { chatFolder } from "#server/workspace/workspace"

export const badRequest = () => Effect.fail(new HttpApiError.BadRequest())

// The agents a skill is limited to: each must exist and be a teammate (not archived, not the Builder). Deduplicated.
export const skillAgents = (store: Repository, ids: ReadonlyArray<string> | undefined) =>
  Effect.gen(function* () {
    const wanted = [...new Set(ids ?? [])]
    const all = yield* store.agents()
    return wanted.every((id) => all.some((a) => a.id === id && isTeammate(a))) ? wanted : undefined
  })

export const found = <A, E, R>(e: Effect.Effect<A | undefined, E, R>) => Effect.flatMap(e, (a) => (a === undefined ? notFound() : Effect.succeed(a)))

// The processes a chat started (its shells, its agent sessions) → the chat's folder, to place the servers they run.
export function ownedBy(runtime: RuntimeService, terminals: Terminals["Service"], folders: ReadonlyMap<string, string>): Map<number, string> {
  const owned = new Map<number, string>()
  for (const t of terminals.live()) if (folders.has(t.chatId)) owned.set(t.pid, folders.get(t.chatId)!)
  for (const s of runtime.liveSessions()) if (s.pid && folders.has(s.chatId)) owned.set(s.pid, folders.get(s.chatId)!)
  return owned
}

// The folder the chat's agents and shells work in.
export const chatRoot = (id: string) => Effect.flatMap(chatFolder(id), (root) => (root === undefined ? notFound() : Effect.succeed(root)))

// The "chats" group is one layer split over several files: each builds part of its handlers, typed by the
// endpoint they implement, and chats.ts hands them all to `handleAll`.
type Groups = typeof Api extends HttpApi.HttpApi<string, infer G> ? G : never
type ChatEndpoints = HttpApiGroup.WithIdentifier<Groups, "chats">["endpoints"]
type ChatHandlers = { readonly [K in keyof ChatEndpoints]?: HttpApiEndpoint.Handler<ChatEndpoints[K], HttpApiEndpoint.MiddlewareError<ChatEndpoints[K]>, any> }
export const chatHandlers = <const T extends ChatHandlers>(handlers: T) => handlers
