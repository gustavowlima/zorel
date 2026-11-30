import { isTeammate } from "@zorel/contracts"
import { Effect } from "effect"
import { HttpApiError } from "effect/http-api"
import { type Repository } from "../db.ts"
import { type RuntimeService } from "../runtime.ts"
import { notFound } from "../route-helpers.ts"
import { liveTerminals } from "../terminals.ts"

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
export function ownedBy(runtime: RuntimeService, folders: ReadonlyMap<string, string>): Map<number, string> {
  const owned = new Map<number, string>()
  for (const t of liveTerminals()) if (folders.has(t.chatId)) owned.set(t.pid, folders.get(t.chatId)!)
  for (const s of runtime.liveSessions()) if (s.pid && folders.has(s.chatId)) owned.set(s.pid, folders.get(s.chatId)!)
  return owned
}
