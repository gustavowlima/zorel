import { appendFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { DataDir } from "../chat"
import { Secrets } from "../secrets"
import { agendaChanged } from "../changes"
import { Engines } from "../engines"
import { MEETING_ACCOUNT_KEY, MEETING_ACCOUNT_NEEDS_SIGN_IN, replaceMeetingSession, savedMeetingCookies } from "./account"
import { cleanName, type MeetingPlatform } from "@zorel/contracts"
import { Clock, Context, Effect, Layer } from "effect"
import { Store, type Repository } from "../db"
import { makeChunker, type Chunk } from "./audio"
import { type Body, CallFailed } from "./bot"
import { beginNotes, writeNotes } from "./generate"
import { MEETING_AUTO_NOTES, MEETING_BOT_ENABLED, MEETING_OPENROUTER_MODEL, MEETING_SPEECH_MODEL } from "./keys"
import { meetingAddress, openMeet } from "./meet"
import { DEFAULT_SPEECH_MODEL, isSpeechModel, type LocalSpeechModelId, prepareMeetingModel } from "./model"
import { localTranscriber, openRouterTranscriber, type Transcribe } from "./transcriber"

export interface Call {
  readonly meetingId: string
  readonly personId: string
  readonly useSavedAccount?: boolean
  readonly platform: MeetingPlatform
  readonly url: string
}

type Write = Repository["addSegment"]
const energy = (samples: Float32Array) => {
  let sum = 0
  for (const sample of samples) sum += sample * sample
  return sum / Math.max(1, samples.length)
}
const audible = (samples: Float32Array) => energy(samples) > 0.0001

export const liveBody = (call: Call, prepare: Effect.Effect<Transcribe, CallFailed>, append: Write, open = openMeet): Body => (control) =>
  Effect.gen(function* () {
    const url = meetingAddress(call.url)
    if (!url) return yield* new CallFailed({ reason: "unavailable" })
    // Prepare the local model before joining so setup failures never send the bot into a call.
    const transcribe = yield* prepare
    const meet = yield* open(url)
    yield* meet.join(control)

    let seq = 0
    const put = (startMs: number, endMs: number, text: string, gap: boolean, speaker: string | null = null) =>
      Effect.suspend(() => append(call.meetingId, { seq: seq++, startMs, endMs, text, gap, speaker }))
    const chunker = makeChunker()
    const save = ({ samples, startMs, endMs, speaker }: Chunk) => transcribe(samples).pipe(
      Effect.matchEffect({ onFailure: () => put(startMs, endMs, "", true, speaker), onSuccess: (text) => text ? put(startMs, endMs, text, false, speaker) : Effect.void }),
      Effect.onInterrupt(() => put(startMs, endMs, "", true, speaker))
    )
    const flush = Effect.suspend(() => Effect.forEach(chunker.flush(), save, { discard: true }))
    yield* Effect.addFinalizer(() => Effect.andThen(
      Effect.ignore(meet.audio(false)),
      flush.pipe(Effect.interruptible, Effect.timeoutOption("15 seconds"), Effect.asVoid)
    ))
    yield* meet.audio(true)
    yield* control.heard
    yield* control.people(1) // unknown until Meet exposes a participant count
    yield* control.setState("in_call")

    let lostAt: number | undefined
    let lastFrames = yield* Clock.currentTimeMillis
    // What the tap hears, every 10 s, as numbers only (never audio or words): tells a silent tap from a silent room.
    let levelAt = lastFrames
    let levelFrames = 0
    let levelPeak = 0
    let levelChunks = 0
    // Debugging only: with ZOREL_MEETING_DEBUG_PCM=<dir> the audio handed to the chunker is also written there as raw 16 kHz mono s16le
    // (ffmpeg -f s16le -ar 16000 -ac 1 -i x.pcm x.wav), to hear what the transcriber hears. Off unless that variable is set.
    const debugDir = process.env.ZOREL_MEETING_DEBUG_PCM
    const debugFile = debugDir ? join(debugDir, `${call.meetingId}.pcm`) : undefined
    if (debugDir) mkdirSync(debugDir, { recursive: true })
    const initialCount = yield* meet.others
    if (initialCount !== undefined) yield* control.people(initialCount)
    while (true) {
      yield* Effect.sleep("400 millis")
      const present = yield* meet.present
      if (present === false) return

      const now = yield* Clock.currentTimeMillis
      if (!present) {
        if (lostAt === undefined) {
          yield* meet.audio(false)
          lostAt = now
          yield* control.setState("paused")
          yield* flush
        }
        if (now - lostAt >= 30_000) return yield* new CallFailed({ reason: "page_not_recognised" })
        continue
      }
      const next = yield* meet.others
      if (next !== undefined) yield* control.people(next)
      if (lostAt !== undefined) {
        lostAt = undefined
        lastFrames = now
        yield* meet.audio(true)
        yield* control.setState("in_call")
      }

      const batch = yield* meet.drain
      if (!batch) return yield* new CallFailed({ reason: "media_unreachable" })
      if (batch.frames.length) lastFrames = now
      else if (now - lastFrames >= 10_000) return yield* new CallFailed({ reason: "media_unreachable" })
      if (batch.droppedFrom !== undefined && batch.droppedTo !== undefined) {
        yield* flush
        yield* put(batch.droppedFrom, batch.droppedTo, "", true)
      }
      for (const frame of batch.frames) {
        const samples = Float32Array.from(frame.samples)
        if (debugFile) appendFileSync(debugFile, Buffer.from(Int16Array.from(samples, (v) => Math.max(-1, Math.min(1, v)) * 32767).buffer))
        levelFrames++
        levelPeak = Math.max(levelPeak, Math.sqrt(energy(samples)))
        if (audible(samples)) yield* control.heard
        const chunks = chunker.push({ samples, atMs: frame.atMs, speaker: frame.speaker ? cleanName(frame.speaker) || null : null })
        levelChunks += chunks.length
        yield* Effect.forEach(chunks, save, { discard: true })
      }
      if (now - levelAt >= 10_000) {
        yield* Effect.logInfo("meeting audio level", { meetingId: call.meetingId, frames: levelFrames, peakRms: Number(levelPeak.toFixed(4)), chunks: levelChunks, mirrored: batch.mirrored })
        levelAt = now
        levelFrames = 0
        levelPeak = 0
        levelChunks = 0
      }
    }
  })

export { MEETING_AUTO_NOTES, MEETING_BOT_ENABLED, MEETING_OPENROUTER_MODEL, MEETING_SPEECH_MODEL, MEETING_SUMMARY_MODEL } from "./keys"

export class MeetingRunner extends Context.Service<MeetingRunner, { readonly body: (call: Call) => Body }>()("MeetingRunner") {
  static live = Layer.effect(MeetingRunner, Effect.gen(function* () {
    const store = yield* Store
    const secrets = yield* Secrets
    const dataDir = yield* DataDir
    const root = join(dataDir, "meeting-models")
    // What writing the notes needs, kept to run it after the call (and the call's scope) is over.
    const services = yield* Effect.context<Store | Secrets | Engines | DataDir>()
    const background = yield* Effect.scope
    const transcribers = new Map<LocalSpeechModelId, ReturnType<typeof localTranscriber>>()
    // The model chosen in settings, read when each call starts; it downloads first if it is not installed.
    const prepare = Effect.gen(function* () {
      const saved = yield* store.preference(MEETING_SPEECH_MODEL)
      const id = isSpeechModel(saved ?? undefined) ? saved as typeof DEFAULT_SPEECH_MODEL | "openrouter" : DEFAULT_SPEECH_MODEL
      if (id === "openrouter") {
        const key = secrets.get("OPENROUTER_API_KEY")
        const model = yield* store.preference(MEETING_OPENROUTER_MODEL)
        // Both the key and a model the person chose are needed: nothing is sent anywhere before that.
        return key && model ? openRouterTranscriber(key, model) : yield* new CallFailed({ reason: "model_unavailable" })
      }
      // Always check the files first: a model deleted in settings downloads again instead of running from memory.
      const directory = yield* prepareMeetingModel(root, id)
      const cached = transcribers.get(id)
      if (cached) return yield* cached
      const created = localTranscriber(directory, id)
      transcribers.set(id, created)
      return yield* created
    })
    return { body: (call: Call): Body => (control) => Effect.gen(function* () {
      if ((yield* store.preference(MEETING_BOT_ENABLED)) !== "1") return yield* new CallFailed({ reason: "unavailable" })
      // When the call ends, however it ends: a model writes the notes and the points, in the background, so leaving is not held up.
      yield* Effect.addFinalizer(() => Effect.gen(function* () {
        if ((yield* store.preference(MEETING_AUTO_NOTES)) === "0") return
        const lines = yield* store.segmentsOf(call.meetingId)
        if (!lines.some((line) => !line.gap && line.text.trim()) || !beginNotes(call.meetingId)) return
        yield* Effect.forkIn(writeNotes(call.meetingId).pipe(
          Effect.provide(services),
          Effect.catchCause((cause) => Effect.logWarning("meeting notes were not written", { meetingId: call.meetingId, cause: String(cause) }))
        ), background)
      }))
      const saved = call.useSavedAccount ? secrets.get(MEETING_ACCOUNT_KEY) : undefined
      if (!saved) return yield* liveBody(call, prepare, store.addSegment)(control)

      const cookies = savedMeetingCookies(saved)
      const expire = replaceMeetingSession(secrets, MEETING_ACCOUNT_NEEDS_SIGN_IN, saved).pipe(
        Effect.flatMap((updated) => updated ? agendaChanged(call.personId) : Effect.void),
        Effect.catchCause(() => Effect.logWarning("Could not mark the Zorel Notes Google session for sign-in"))
      )
      if (!cookies) {
        if (saved !== MEETING_ACCOUNT_NEEDS_SIGN_IN) yield* expire
        return yield* new CallFailed({ reason: "signin_required" })
      }

      let expected = saved
      const open: typeof openMeet = (url) => Effect.map(openMeet(url, cookies, (renewed) => {
        const next = JSON.stringify(renewed)
        return replaceMeetingSession(secrets, next, expected).pipe(
          Effect.tap((updated) => Effect.sync(() => { if (updated) expected = next })),
          Effect.asVoid
        )
      }), (meet) => ({
        ...meet,
        join: (control) => meet.join(control).pipe(
          Effect.tapError(({ reason }) => reason === "signin_required" ? expire : Effect.void)
        )
      }))
      yield* liveBody(call, prepare, store.addSegment, open)(control)
    }) }
  }))
}
