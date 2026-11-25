// Spec 031: the caller's own agenda. Meetings through their own calendar sign-in only (no one else's); routines are the
// next runs of the routines they see. The window and a meeting's times are checked by the contract (AgendaQuery,
// NewMeeting, MeetingPatch).
import { AgendaFailed, Api } from "@zorel/contracts"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Actor } from "./access.ts"
import { agendaReader, type Signed } from "./agenda.ts"
import { Store } from "./db.ts"
import { accountOf, isSignedIn } from "./oauth.ts"
import { visibleRoutines } from "./route-helpers.ts"
import { plannedRuns } from "./routine-runs.ts"
import { Secrets } from "./secrets.ts"
import { profileOf } from "./time-profile.ts"
import { Tools } from "./tools.ts"

export const AgendaGroup = HttpApiBuilder.group(Api, "agenda", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    const secrets = yield* Secrets
    const { hub } = yield* Tools
    const reader = agendaReader(hub)
    const signed = (me: string) =>
      Effect.map(store.mcpServers(), (all): Signed[] => all.filter((s) => s.enabled && s.auth === "oauth" && isSignedIn(secrets, s.id, me)).map((server) => ({ server, email: accountOf(secrets, server.id, me) ?? null })))
    const write = (patch: Parameters<typeof reader.write>[2], id?: string) =>
      Effect.gen(function* () {
        const me = (yield* Actor).id
        const mine = yield* signed(me)
        return yield* Effect.tryPromise({ try: () => reader.write(mine, me, patch, id), catch: (e) => new AgendaFailed({ message: e instanceof Error ? e.message : String(e) }) })
      })
    return h
      .handle("list", ({ query }) =>
        Effect.gen(function* () {
          const me = (yield* Actor).id
          const mine = yield* signed(me)
          const { account, items } = yield* Effect.promise(() => reader.meetings(mine, me, query.from, query.to))
          const p = yield* profileOf(store)
          const shown = yield* visibleRoutines
          const routines = (yield* store.routines()).filter((r) => shown.has(r.id))
          const names = new Map(routines.map((r) => [r.id, r.name]))
          const runs = plannedRuns(routines, p.zone, p.start, Math.max(query.from, Date.now()), query.to).map((run) => ({
            id: `routine:${run.routineId}:${run.at}`, kind: "routine" as const, title: names.get(run.routineId) ?? "", start: run.at, end: run.at + 30 * 60_000, routineId: run.routineId
          }))
          return { account, items: [...items, ...runs].sort((a, b) => a.start - b.start) }
        })
      )
      .handle("create", ({ payload }) => write(payload))
      .handle("update", ({ params, payload }) => write(payload, params.id))
  })
)
