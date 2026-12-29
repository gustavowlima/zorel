// Spec 031: the caller's own agenda. Meetings through their own calendar sign-in only (no one else's); routines are the
// next runs of the routines they see. The window and a meeting's times are checked by the contract (AgendaQuery,
// NewMeeting, MeetingPatch).
import { AgendaFailed, Api } from "@zorel/contracts"
import { GOOGLE_CALENDAR_LIST_SCOPE, GOOGLE_TASKS_SCOPE } from "@zorel/contracts/cloud"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Actor, LOCAL_ACTOR, People } from "#server/access/access"
import { Agenda } from "./agenda"
import { GoogleCalendar } from "./google"
import { Store } from "#server/db"
import { visibleRoutines } from "#server/http/route-helpers"
import { plannedRuns } from "#server/routines/routine-runs"
import { staysRunning } from "#server/lib/scoped-run"
import { profileOf } from "#server/routines/time-profile"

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
      .handle("startNow", ({ payload }) => Effect.flatMap(Actor, (me) =>
        told(stays(Effect.tap(google.startMeeting(me.id, payload), agenda.refresh(me.id))))
      ))
      .handle("addConference", ({ params }) => Effect.flatMap(Actor, (me) =>
        told(stays(Effect.tap(google.addConference(me.id, params.id), () => agenda.refresh(me.id))))
      ))
      .handle("conference", ({ params }) => Effect.flatMap(Actor, (me) =>
        told(Effect.tap(google.conference(me.id, params.id), (result) =>
          result.status === "ready" ? agenda.refresh(me.id) : Effect.void
        ))
      ))
      .handle("update", ({ params, payload }) => write(payload, params.id))
      .handle("deleteMeeting", ({ params }) => Effect.flatMap(Actor, (me) =>
        told(stays(Effect.tap(google.deleteMeeting(me.id, params.id), () => agenda.refresh(me.id))))
      ))
      .handle("google", () => Effect.map(Actor, (a) => google.status(a.id)))
      .handle("googleConnect", ({ query }) =>
        Effect.gen(function* () {
          const { id } = yield* Actor
          const people = yield* People
          const authorizeUrl = yield* told(google.start(id, () => people.exists(id), query.drive === "1"))
          const scopes = new URL(authorizeUrl).searchParams.get("scope")?.split(/\s+/)
          const limited = !scopes?.includes(GOOGLE_CALENDAR_LIST_SCOPE) && !scopes?.includes(GOOGLE_TASKS_SCOPE)
          return { authorizeUrl, ...(limited && { limited }) }
        })
      )
      .handle("googleClient", () => clientInfo)
      .handle("setGoogleClient", ({ payload }) => Effect.andThen(google.setClient(payload.clientId, payload.clientSecret), clientInfo))
      .handle("clearGoogleClient", () => Effect.andThen(google.clearClient, clientInfo))
      .handle("googleDisconnect", () =>
        Effect.gen(function* () {
          const me = (yield* Actor).id
          yield* agenda.disconnectGoogle(me)
          return google.status(me)
        })
      )
  })
)
