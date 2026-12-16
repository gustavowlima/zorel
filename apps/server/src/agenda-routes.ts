// Spec 031: the caller's own agenda. Meetings through their own calendar sign-in only (no one else's); routines are the
// next runs of the routines they see. The window and a meeting's times are checked by the contract (AgendaQuery,
// NewMeeting, MeetingPatch).
import { AgendaFailed, Api } from "@zorel/contracts"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Actor, LOCAL_ACTOR } from "./access.ts"
import { Agenda } from "./agenda.ts"
import { GoogleCalendar } from "./google.ts"
import { Store } from "./db.ts"
import { visibleRoutines } from "./route-helpers.ts"
import { plannedRuns } from "./routine-runs.ts"
import { staysRunning } from "./scoped-run.ts"
import { profileOf } from "./time-profile.ts"

export const AgendaGroup = HttpApiBuilder.group(Api, "agenda", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    const google = yield* GoogleCalendar
    const agenda = yield* Agenda
    const told = Effect.mapError((e: { readonly message: string }) => new AgendaFailed({ message: e.message }))
    // One client per Zorel; on a team server only owners/admins set it (also enforced by adminCheck).
    const clientInfo = Effect.map(Actor, (a) => ({ ...google.clientInfo(), team: a.id !== LOCAL_ACTOR.id, canEdit: a.role !== "member" }))
    const stays = yield* staysRunning
    // Once sent, the calendar may have it: leaving halfway neither cancels it nor keeps the old week in memory.
    const write = (patch: Parameters<typeof agenda.write>[1], id?: string) => Effect.flatMap(Actor, (me) => told(stays(agenda.write(me.id, patch, id))))
    return h
      .handle("list", ({ query }) =>
        Effect.gen(function* () {
          const me = (yield* Actor).id
          const { account, items } = yield* agenda.meetings(me, query.from, query.to)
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
      .handle("google", () => Effect.map(Actor, (a) => google.status(a.id)))
      .handle("googleConnect", () => Effect.flatMap(Actor, (a) => told(Effect.map(google.start(a.id), (authorizeUrl) => ({ authorizeUrl })))))
      .handle("googleClient", () => clientInfo)
      .handle("setGoogleClient", ({ payload }) => Effect.andThen(google.setClient(payload.clientId, payload.clientSecret), clientInfo))
      .handle("clearGoogleClient", () => Effect.andThen(google.clearClient, clientInfo))
      .handle("googleDisconnect", () =>
        Effect.gen(function* () {
          const me = (yield* Actor).id
          yield* google.disconnect(me)
          yield* agenda.forget(me)
          return google.status(me)
        })
      )
  })
)
