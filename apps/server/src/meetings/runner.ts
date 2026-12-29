import { appendFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { People } from "#server/access/access"
import { DataDir } from "#server/storage/data-dir"
import { Secrets } from "../secrets"
import { agendaChanged } from "#server/lib/changes"
import { Engines } from "../engines"
import { MEETING_ACCOUNT_KEY, MEETING_ACCOUNT_NEEDS_SIGN_IN, replaceMeetingSession, savedMeetingCookies } from "./account"
import { cleanName, type MeetingPlatform } from "@zorel/contracts"
import { Clock, Context, Effect, Layer } from "effect"
import { GoogleCalendar } from "#server/agenda/google"
import { Store, type Repository } from "../db"
import { makeChunker, type Chunk } from "./audio"
import { type Body, CallFailed } from "./bot"
import { beginNotes, writeNotes } from "./generate"
import { MEETING_AUTO_NOTES, MEETING_BOT_ENABLED, MEETING_OPENROUTER_MODEL, MEETING_SPEECH_MODEL } from "./keys"
import { meetingAddress, openMeet } from "./meet"
import { DEFAULT_SPEECH_MODEL, isSpeechModel, type LocalSpeechModelId, prepareMeetingModel } from "./model"
import { chatCommand, chatLines, isOwnerName, MAX_ASKED, spokenCommand } from "./commands"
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

/** What a person asked of Zorel in the call, aloud or in the Meet chat: it becomes an open action of the meeting. */
export interface Asked { readonly meetingId: string; readonly source: "voice" | "chat"; readonly text: string; readonly speaker: string | null; readonly segments: ReadonlyArray<number> }

export const liveBody = (call: Call, prepare: Effect.Effect<Transcribe, CallFailed>, append: Write, open = openMeet, asked: (request: Asked) => Effect.Effect<void> = () => Effect.void, owner: readonly string[] = []): Body => (control) =>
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
    // "Zorel, ..." aloud: the words after the name are the request; the name alone asks for the next line of the same speaker.
    // Only the person who sent the bot may ask Zorel for things: a stranger saying the name or typing "@zorel" is ignored, never stored,
    // and never answered. Without the owner's name, the one other person in the call is taken to be them.
    let others = 0
    let accepted = 0
    const mayAsk = (speaker: string | null) => owner.length
      ? speaker ? owner.some((name) => isOwnerName(name, speaker)) : others === 1
      : others === 1
    const ask = (request: Asked) => Effect.suspend(() => {
      if (accepted >= MAX_ASKED || !mayAsk(request.speaker)) return Effect.logInfo("meeting request ignored", { source: request.source, known: request.speaker !== null, owner: owner.length > 0, others }).pipe(Effect.as(false))
      accepted++
      return asked(request).pipe(Effect.as(true))
    })
    let waiting: { speaker: string | null } | undefined
    const heard = (text: string, speaker: string | null, at: number) => Effect.gen(function* () {
      const request = spokenCommand(text)
      if (request === null) {
        if (waiting && (waiting.speaker === speaker || speaker === null)) yield* ask({ meetingId: call.meetingId, source: "voice", text: text.trim().slice(0, 300), speaker: waiting.speaker, segments: [at] })
        waiting = undefined
        return
      }
      waiting = request === "" ? { speaker } : undefined
      if (request !== "") yield* ask({ meetingId: call.meetingId, source: "voice", text: request, speaker, segments: [at] })
    })
    const save = ({ samples, startMs, endMs, speaker }: Chunk) => transcribe(samples).pipe(
      Effect.matchEffect({ onFailure: () => put(startMs, endMs, "", true, speaker), onSuccess: (text) => text ? Effect.suspend(() => { const at = seq; return put(startMs, endMs, text, false, speaker).pipe(Effect.andThen(heard(text, speaker, at))) }) : Effect.void }),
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
    // The Meet chat, read every 2 s: a message that mentions Zorel is a request, answered in the chat. Each message is handled once.
    let chatAt = 0
    const handled = new Map<string, number>()
    const OWN = /^(you|você|zorel notes)$/i
    const readChat = (now: number) => Effect.gen(function* () {
      if (!meet.chat || now - chatAt < 2_000) return
      chatAt = now
      const panel = yield* meet.chat.pipe(Effect.catch(() => Effect.succeed(undefined)))
      if (!panel) return
      if (debugDir) appendFileSync(join(debugDir, `${call.meetingId}.chat.txt`), `--- ${new Date(now).toISOString()}\n${panel}\n`)
      const seen = new Map<string, number>()
      for (const line of chatLines(panel)) {
        const key = `${line.sender}|${line.text}`
        const nth = seen.get(key) ?? 0
        seen.set(key, nth + 1)
        if (nth < (handled.get(key) ?? 0)) continue
        handled.set(key, nth + 1)
        const request = OWN.test(line.sender) ? null : chatCommand(line.text)
        if (request === null) continue
        const taken = yield* ask({ meetingId: call.meetingId, source: "chat", text: request, speaker: cleanName(line.sender) || null, segments: [] })
        // The answer repeats nothing of the message, and only the owner gets one.
        if (taken && meet.say) yield* meet.say("✓ Zorel").pipe(Effect.ignore)
      }
    })
    const initialCount = yield* meet.others
    if (initialCount !== undefined) {
      others = initialCount
      yield* control.people(initialCount)
    }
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
      if (next !== undefined) {
        others = next
        yield* control.people(next)
      }
      if (lostAt !== undefined) {
        lostAt = undefined
        lastFrames = now
        yield* meet.audio(true)
        yield* control.setState("in_call")
      }

      yield* readChat(now)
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
    // A request made in the call: an open action of the meeting, with the person who asked as its owner.
    const people = yield* People
    const google = yield* Effect.serviceOption(GoogleCalendar)
    const asked = (request: Asked) => store.addMeetingItem(request.meetingId, { kind: "action", text: request.text, owner: request.speaker, segments: request.segments, source: request.source })
    return { body: (call: Call): Body => (control) => Effect.gen(function* () {
      // Who the owner is in the call: the profile name and the connected Google account's e-mail ("ana.souza@..." shows up as "Ana Souza").
      const email = google._tag === "Some" ? google.value.account(call.personId) : undefined
      const owner = [people.name?.(call.personId), email?.split("@")[0]?.replace(/[._+-]+/g, " ")].filter((n): n is string => !!n?.trim())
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
      if (!saved) return yield* liveBody(call, prepare, store.addSegment, openMeet, asked, owner)(control)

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
      yield* liveBody(call, prepare, store.addSegment, open, asked, owner)(control)
    }) }
  }))
}
