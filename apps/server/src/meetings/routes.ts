// Spec 049 FR-001: /api/meetings. Per caller: a meeting is its person's alone, anyone else gets "not found".
// The link is canonicalized (only a Google Meet call is accepted), stored sealed and searched by an HMAC of its key;
// it never reaches a log or an audit entry (FR-002), which carry the action, the meeting id and the reason only.
import { Api, MEETING_LIMITS, meetingKey, SEGMENT_PAGE, type Meeting } from "@zorel/contracts"
import { createHmac, randomBytes } from "node:crypto"
import { Effect, Layer } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { Actor } from "../access"
import { Actions, Audit } from "../audit"
import { type Repository, Store } from "../db"
import { notFound } from "../route-helpers"
import { Secrets, seal, unseal } from "../secrets"
import { MeetingBot, type Sink } from "./bot"
import { MeetingRunner } from "./runner"

export const MEETINGS_KEY = "meetings-key" // seals the links and keys the hash that finds a live call by its link

type Row = NonNullable<Effect.Success<ReturnType<Repository["meeting"]>>>
const viewOf = (r: Row): Meeting => ({ id: r.id, personId: r.personId, agentId: r.agentId, platform: "google-meet", title: r.title, state: r.state as Meeting["state"], failure: r.failure as Meeting["failure"], ending: r.ending as Meeting["ending"], startedAt: r.startedAt, endedAt: r.endedAt, createdAt: r.createdAt })

// The bot, writing each state it passes through into the store; at boot it marks calls a restart cut short.
export const MeetingBotLive = Layer.unwrap(
  Effect.gen(function* () {
    const store = yield* Store
    const sink: Sink = { state: (id, state, extra) => store.setMeetingState(id, state, extra ?? {}) }
    return MeetingBot.layer({ sink, interrupt: store.interruptLiveMeetings(), limit: 1, limits: MEETING_LIMITS })
  })
)

export const MeetingsRoutes = HttpApiBuilder.group(Api, "meetings", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    const secrets = yield* Secrets
    const audit = yield* Audit
    const bot = yield* MeetingBot
    const runner = yield* MeetingRunner
    const key = Effect.gen(function* () {
      if (!secrets.get(MEETINGS_KEY)) yield* secrets.set(MEETINGS_KEY, randomBytes(32).toString("hex"))
      return Buffer.from(secrets.get(MEETINGS_KEY)!, "hex")
    })
    const mine = (id: string) =>
      Effect.gen(function* () {
        const row = yield* store.meeting(id)
        return row && row.personId === (yield* Actor).id ? row : yield* notFound()
      })
    const actor = Effect.map(Actor, (me) => ({ type: "user" as const, id: me.id }))
    return h
      .handle("list", () => Effect.flatMap(Actor, (me) => Effect.map(store.meetingsOf(me.id), (rows) => rows.map(viewOf))))
      .handle("get", ({ params, query }) =>
        Effect.gen(function* () {
          const row = yield* mine(params.id)
          const segments = (yield* store.segmentsOf(row.id, query.from ?? 0)).slice(0, SEGMENT_PAGE)
          return { meeting: viewOf(row), segments, items: (yield* store.meetingItemsOf(row.id)).map((i) => ({ id: i.id, meetingId: i.meetingId, kind: i.kind, text: i.text, owner: i.owner, due: i.due, segments: i.segments })) }
        })
      )
      .handle("start", ({ payload }) =>
        Effect.gen(function* () {
          const me = yield* Actor
          const canonical = meetingKey(payload.url)
          if (!canonical) return yield* new HttpApiError.BadRequest()
          const k = yield* key
          const keyHash = createHmac("sha256", k).update(canonical).digest("hex")
          // One bot per meeting per server (M14): the same person asking again gets the call that is already live.
          // Another person's live call is not theirs to read, so it is a conflict until recipients exist.
          const live = yield* store.liveMeetingByKey(keyHash)
          if (live) return live.personId === me.id ? viewOf(live) : yield* new HttpApiError.Conflict()
          const row = yield* store.addMeeting({ personId: me.id, agentId: payload.agentId ?? null, title: payload.title ?? "", urlSealed: seal(k, payload.url.trim()).toString("base64"), keyHash })
          const call = { meetingId: row.id, personId: me.id, platform: "google-meet" as const, get url() { return unseal(k, Buffer.from(row.urlSealed, "base64")) } }
          const started = yield* Effect.exit(bot.start({ meetingId: row.id, personId: me.id, body: runner.body(call) }))
          if (started._tag === "Failure") {
            yield* store.setMeetingState(row.id, "failed", { failure: "limit_reached", endedAt: Date.now() })
            yield* audit.record(Actions.meetingFailed, { target: { id: row.id, name: row.id }, actor: yield* actor, reason: "limit_reached" })
            return yield* new HttpApiError.Conflict()
          }
          yield* audit.record(Actions.meetingStarted, { target: { id: row.id, name: row.id }, actor: yield* actor })
          return viewOf((yield* store.meeting(row.id))!)
        })
      )
      .handle("leave", ({ params }) =>
        Effect.gen(function* () {
          const row = yield* mine(params.id)
          if (yield* bot.stop(row.id)) yield* audit.record(Actions.meetingLeft, { target: { id: row.id, name: row.id }, actor: yield* actor })
        })
      )
  })
)
