// Spec 049 FR-001: /api/meetings. Per caller: a meeting is its person's alone, anyone else gets "not found".
// The link is canonicalized (only a Google Meet call is accepted), stored sealed and searched by an HMAC of its key;
// it never reaches a log or an audit entry (FR-002), which carry the action, the meeting id and the reason only.
import { Api, MEETING_LIMITS, MeetingNotesConflict, MeetingStartConflict, meetingKey, SEGMENT_PAGE, type Meeting, type NewMeetingCall } from "@zorel/contracts"
import { createHmac, randomBytes } from "node:crypto"
import { join } from "node:path"
import { Effect, Layer, Semaphore } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { HttpServerResponse } from "effect/http"
import { Actor, People } from "#server/access/access"
import { DataDir } from "#server/storage/data-dir"
import { Actions, Audit } from "#server/access/audit"
import { type Repository, Store } from "../db"
import { notFound } from "#server/http/route-helpers"
import { Secrets, seal, unseal } from "../secrets"
import { MeetingBot, type Sink } from "./bot"
import { MEETING_ACCOUNT_KEY, savedMeetingCookies } from "./account"
import { checkMeetingBrowser } from "./meet"
import { openRouterAudioModels } from "./openrouter-models"
import { reviseMeetingNotes } from "./notes"
import { dictate, localSpeechModels, warm } from "./dictation"
import { DEFAULT_SPEECH_MODEL, isDownloading, isSpeechModel, type LocalSpeechModelId, type SpeechModelId, removeSpeechModel, speechModelStatus, startSpeechModelDownload } from "./model"
import { MEETING_AUTO_NOTES, MEETING_BOT_ENABLED, MEETING_OPENROUTER_MODEL, MEETING_SPEECH_MODEL, MEETING_SUMMARY_MODEL } from "./keys"
import { MeetingRunner } from "./runner"
import { beginNotes, meetingDay, notesStatus, writeNotes } from "./generate"
import { triageSuggestion } from "./triage"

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
    const starting = yield* Semaphore.make(1)
    const modelsRoot = join(yield* DataDir, "meeting-models")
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
    const chosenSpeechModel = Effect.map(store.preference(MEETING_SPEECH_MODEL), (saved) => isSpeechModel(saved ?? undefined) ? saved as SpeechModelId : DEFAULT_SPEECH_MODEL)
    const settings = Effect.gen(function* () {
      const me = yield* Actor
      const enabled = (yield* store.preference(MEETING_BOT_ENABLED)) === "1"
      const canEdit = me.role !== "member"
      const models = canEdit ? {
        speechModel: yield* chosenSpeechModel,
        speechModels: yield* Effect.promise(() => speechModelStatus(modelsRoot, !!secrets.get("OPENROUTER_API_KEY"))),
        summaryModel: (yield* store.preference(MEETING_SUMMARY_MODEL)) || null,
        openRouterModel: (yield* store.preference(MEETING_OPENROUTER_MODEL)) || null,
        autoNotes: (yield* store.preference(MEETING_AUTO_NOTES)) !== "0"
      } : {}
      if (me.role !== "owner" || me.deviceKind === "phone") return { enabled, canEdit, ...models }
      const saved = secrets.get(MEETING_ACCOUNT_KEY)
      const accountConfigured = !!(saved && savedMeetingCookies(saved))
      return { enabled, canEdit, ...models, accountConfigured, ...(saved && !accountConfigured && { accountNeedsSignIn: true }) }
    })
    const detailOf = (row: Row, from: number) =>
      Effect.gen(function* () {
        const segments = (yield* store.segmentsOf(row.id, from)).slice(0, SEGMENT_PAGE)
        const status = notesStatus(row.id)
        return {
          meeting: viewOf(row), segments, notesMarkdown: row.notesMarkdown, ...(status && { notesStatus: status }),
          items: (yield* store.meetingItemsOf(row.id)).map((i) => ({ id: i.id, meetingId: i.meetingId, kind: i.kind, text: i.text, owner: i.owner, due: i.due, segments: i.segments, proposal: i.proposal, status: i.status, source: i.source }))
        }
      })
    const admin = Effect.flatMap(Actor, (me) => me.role === "member" ? Effect.fail(new HttpApiError.Forbidden()) : Effect.void)
    const start = (payload: NewMeetingCall) => Effect.gen(function* () {
      const me = yield* Actor
      const people = yield* People
      if (!people.exists(me.id)) return HttpServerResponse.empty({ status: 403 })
      const canonical = meetingKey(payload.url)
      if (!canonical) return yield* new HttpApiError.BadRequest()
      const k = yield* key
      const keyHash = createHmac("sha256", k).update(canonical).digest("hex")
      // One bot per meeting per server (M14): the same person asking again gets the call that is already live.
      // Another person's live call is not theirs to read, so it is a conflict until recipients exist.
      const live = yield* store.liveMeetingByKey(keyHash)
      if (live) return live.personId === me.id ? viewOf(live) : yield* new MeetingStartConflict({ reason: "already_active" })
      // No bot goes out before Zorel Notes is signed in: Google Meet refuses most guests. A member's bot still never carries that session (`useSavedAccount`).
      const savedAccount = secrets.get(MEETING_ACCOUNT_KEY)
      if (!savedAccount || !savedMeetingCookies(savedAccount)) {
        return yield* new MeetingStartConflict({ reason: "signin_required" })
      }
      const row = yield* store.addMeeting({ personId: me.id, agentId: payload.agentId ?? null, title: payload.title ?? "", urlSealed: seal(k, payload.url.trim()).toString("base64"), keyHash })
      const call = {
        meetingId: row.id, personId: me.id, platform: "google-meet" as const,
        useSavedAccount: me.role === "owner",
        get url() { return unseal(k, Buffer.from(row.urlSealed, "base64")) }
      }
      const started = yield* Effect.exit(bot.start({ meetingId: row.id, personId: me.id, body: runner.body(call) }))
      if (started._tag === "Failure") {
        yield* store.setMeetingState(row.id, "failed", { failure: "limit_reached", endedAt: Date.now() })
        yield* audit.record(Actions.meetingFailed, { target: { id: row.id, name: row.id }, actor: yield* actor, reason: "limit_reached" })
        return yield* new MeetingStartConflict({ reason: "limit_reached" })
      }
      if (!people.exists(me.id)) {
        yield* bot.stop(row.id)
        return HttpServerResponse.empty({ status: 403 })
      }
      yield* audit.record(Actions.meetingStarted, { target: { id: row.id, name: row.id }, actor: yield* actor })
      return viewOf((yield* store.meeting(row.id))!)
    })
    return h
      .handle("settings", () => settings)
      .handle("setSettings", ({ payload }) => admin.pipe(
        Effect.andThen(Effect.gen(function* () {
          if (payload.enabled !== undefined) yield* store.setPreference(MEETING_BOT_ENABLED, payload.enabled ? "1" : "0")
          if (payload.speechModel !== undefined) yield* store.setPreference(MEETING_SPEECH_MODEL, payload.speechModel)
          if (payload.summaryModel !== undefined) yield* store.setPreference(MEETING_SUMMARY_MODEL, payload.summaryModel ?? "")
          if (payload.openRouterModel !== undefined) yield* store.setPreference(MEETING_OPENROUTER_MODEL, payload.openRouterModel ?? "")
          if (payload.autoNotes !== undefined) yield* store.setPreference(MEETING_AUTO_NOTES, payload.autoNotes ? "1" : "0")
        })),
        Effect.andThen(settings)
      ))
      .handle("openRouterAudioModels", () => admin.pipe(
        Effect.andThen(Effect.tryPromise({ try: () => openRouterAudioModels(), catch: () => new HttpApiError.ServiceUnavailable() }))
      ))
      .handle("downloadSpeechModel", ({ params }) => admin.pipe(
        Effect.andThen(Effect.sync(() => startSpeechModelDownload(modelsRoot, params.id))),
        Effect.andThen(settings)
      ))
      // The chosen model may be deleted too: the next call downloads it again. Only a running download blocks it.
      .handle("removeSpeechModel", ({ params }) => admin.pipe(
        Effect.andThen(Effect.suspend(() => isDownloading(params.id)
          ? Effect.fail(new HttpApiError.Conflict())
          : Effect.promise(() => removeSpeechModel(modelsRoot, params.id))))
      ))
      .handle("dictation", () => Effect.gen(function* () {
        const models = yield* Effect.flatMap(chosenSpeechModel, (chosen) => localSpeechModels(modelsRoot, chosen))
        const ready = models.find((model) => model.installed)
        if (ready) yield* warm(modelsRoot, ready.id as LocalSpeechModelId) // asked when the microphone is pressed
        return { ready: !!ready, canDownload: (yield* Actor).role !== "member", models }
      }))
      .handle("dictate", ({ payload }) => Effect.gen(function* () {
        const model = (yield* Effect.flatMap(chosenSpeechModel, (chosen) => localSpeechModels(modelsRoot, chosen))).find((one) => one.installed)
        if (!model) return yield* new HttpApiError.Conflict()
        const text = yield* Effect.mapError(dictate(modelsRoot, model.id as LocalSpeechModelId, payload.audio), () => new HttpApiError.ServiceUnavailable())
        return { text }
      }))
      .handle("checkBrowser", () => Effect.andThen(admin, checkMeetingBrowser))
      .handle("list", () => Effect.flatMap(Actor, (me) => Effect.map(store.meetingsOf(me.id), (rows) => rows.map(viewOf))))
      .handle("get", ({ params, query }) => Effect.flatMap(mine(params.id), (row) => detailOf(row, query.from ?? 0)))
      .handle("rename", ({ params, payload }) =>
        Effect.gen(function* () {
          const meeting = yield* mine(params.id)
          const title = payload.title.trim()
          yield* store.renameMeeting(meeting.id, title)
          return viewOf({ ...meeting, title })
        })
      )
      .handle("saveNotes", ({ params, payload }) =>
        Effect.gen(function* () {
          const meeting = yield* mine(params.id)
          if (yield* store.saveMeetingNotes(meeting.id, payload.previous, payload.markdown)) return { markdown: payload.markdown }
          const latest = yield* mine(params.id)
          if (latest.notesMarkdown === payload.markdown) return { markdown: payload.markdown }
          return yield* new MeetingNotesConflict({ markdown: latest.notesMarkdown })
        })
      )
      .handle("reviseNotes", ({ params, payload }) =>
        Effect.gen(function* () {
          const meeting = yield* mine(params.id)
          return yield* reviseMeetingNotes(payload, yield* store.segmentsOf(meeting.id))
        })
      )
      .handle("generateNotes", ({ params, payload }) =>
        Effect.gen(function* () {
          const meeting = yield* mine(params.id)
          if (!beginNotes(meeting.id)) return yield* new HttpApiError.Conflict()
          yield* writeNotes(meeting.id, payload.model)
          return yield* detailOf((yield* mine(params.id)), 0)
        })
      )
      // The points made again from the transcript; the notes stay as the person left them.
      .handle("extractItems", ({ params, payload }) =>
        Effect.gen(function* () {
          const meeting = yield* mine(params.id)
          if (!beginNotes(meeting.id)) return yield* new HttpApiError.Conflict()
          yield* writeNotes(meeting.id, payload.model, true)
          return yield* detailOf((yield* mine(params.id)), 0)
        })
      )
      // Accept: the chosen points are marked and offered as one suggestion; "Iniciar" hands it to an agent.
      .handle("acceptItems", ({ params, payload }) =>
        Effect.gen(function* () {
          const meeting = yield* mine(params.id)
          const items = (yield* store.meetingItemsOf(meeting.id)).filter((i) => payload.ids.includes(i.id))
          if (items.length === 0) return yield* new HttpApiError.BadRequest()
          const date = yield* meetingDay(store, meeting)
          const offer = triageSuggestion({ id: meeting.id, title: meeting.title }, items, date, true, new Map((yield* store.segmentsOf(meeting.id)).filter((l) => !l.gap && l.text.trim()).map((l) => [l.seq, l.text.trim()])))!
          const id = crypto.randomUUID()
          yield* store.addSuggestion({ id, ownerId: meeting.personId, connector: "Reuniões", ...offer })
          yield* store.setMeetingItemsStatus(meeting.id, items.map((i) => i.id), "accepted")
          return { suggestionId: id }
        })
      )
      .handle("setItemsStatus", ({ params, payload }) =>
        Effect.gen(function* () {
          const meeting = yield* mine(params.id)
          yield* store.setMeetingItemsStatus(meeting.id, payload.ids, payload.status)
          return yield* detailOf(meeting, 0)
        })
      )
      .handle("pendingItems", () => Effect.flatMap(Actor, (me) => Effect.map(store.meetingsWithOpenItems(me.id), (rows) => rows.map((r) => ({ meetingId: r.meetingId, title: r.title, open: Number(r.open) })))))
      .handle("start", ({ payload }) => start(payload).pipe(Semaphore.withPermit(starting)))
      .handle("retry", ({ params }) =>
        Effect.gen(function* () {
          const previous = yield* mine(params.id)
          if (previous.state !== "failed" && previous.state !== "interrupted") {
            return yield* new MeetingStartConflict({ reason: "retry_unavailable" })
          }
          const k = yield* key
          const url = unseal(k, Buffer.from(previous.urlSealed, "base64"))
          return yield* start({ url, title: previous.title, ...(previous.agentId && { agentId: previous.agentId }) })
        }).pipe(Semaphore.withPermit(starting))
      )
      // Deleting a finished meeting: its transcript, notes and points go with it (they cascade). A call still going is left first.
      .handle("removeRecord", ({ params }) =>
        Effect.gen(function* () {
          const row = yield* mine(params.id)
          if (row.state !== "ended" && row.state !== "failed" && row.state !== "interrupted") return yield* new HttpApiError.Conflict()
          yield* store.deleteMeeting(row.id)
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
