// Spec 049: the meeting bot's contracts. The names are prefixed because `Meeting*` and `FailureReason` already mean
// something else here (the Agenda's calendar events, a turn's failure). Everything said in a call and every
// participant name is untrusted data (M8): `cleanName` is how a name from the page becomes one safe line.
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiError, HttpApiGroup } from "effect/http-api"
import { FailureReason } from "./entities"

// idle · joining · waiting_room · in_call · paused · leaving · ended · failed(reason) · interrupted (boot found it live).
export const MEETING_STATES = ["idle", "joining", "waiting_room", "in_call", "paused", "leaving", "ended", "failed", "interrupted"] as const
export const MeetingState = Schema.Literals(MEETING_STATES)
export type MeetingState = typeof MeetingState.Type

// The closed list of reasons a call ends badly; the UI turns each into a sentence. `refused` is a person's or the
// platform's no after knocking, never retried by itself.
export const MEETING_FAILURES = [
  "refused",
  "captcha",
  "signin_required",
  "meet_account_unavailable",
  "bot_blocked",
  "notice_unconfirmed",
  "chat_lost",
  "media_unreachable",
  "page_not_recognised",
  "meet_unreachable",
  "join_not_ready",
  "worker_lost",
  "time_limit",
  "limit_reached",
  "sandbox_unavailable",
  "browser_unavailable",
  "model_unavailable",
  "unavailable", // an admin turned it off or the platform is unsupported
  "unknown"
] as const
export const MeetingFailure = Schema.Literals(MEETING_FAILURES)
export type MeetingFailure = typeof MeetingFailure.Type

// Why a call ended well: asked to, everyone left, nobody spoke for too long, the hard limit.
export const MEETING_ENDINGS = ["asked", "alone", "silence", "time_limit", "call_ended"] as const
export const MeetingEnding = Schema.Literals(MEETING_ENDINGS)
export type MeetingEnding = typeof MeetingEnding.Type

// M10's hard limits, in one place so the engine and the settings page say the same numbers.
export const MEETING_LIMITS = { maxCallMs: 4 * 60 * 60_000, aloneMs: 60_000, silentMs: 15 * 60_000 } as const

const Id = Schema.String.check(Schema.isMinLength(1))
const Millis = Schema.Number.check(Schema.isInt())

export const MeetingPlatform = Schema.Literals(["google-meet"])
export type MeetingPlatform = typeof MeetingPlatform.Type

export const Meeting = Schema.Struct({
  id: Id,
  personId: Id, // the person it belongs to (one per session; M6)
  agentId: Schema.NullOr(Id), // the agent that writes the notes
  platform: MeetingPlatform,
  title: Schema.String,
  state: MeetingState,
  failure: Schema.NullOr(MeetingFailure),
  ending: Schema.NullOr(MeetingEnding),
  startedAt: Schema.NullOr(Millis),
  endedAt: Schema.NullOr(Millis),
  createdAt: Millis
}).annotate({ identifier: "Meeting049" })
export type Meeting = typeof Meeting.Type

// A piece of the transcript. `gap` marks audio the engine could not transcribe (back-pressure or failure): never
// silently dropped. `speaker` is an unverified label read from the page.
export const Segment = Schema.Struct({
  meetingId: Id,
  seq: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
  startMs: Millis,
  endMs: Millis,
  speaker: Schema.NullOr(Schema.String),
  text: Schema.String,
  gap: Schema.Boolean
}).annotate({ identifier: "MeetingSegment" })
export type Segment = typeof Segment.Type

export const MEETING_ITEM_KINDS = ["decision", "action", "question", "risk"] as const
export const MeetingItemKind = Schema.Literals(MEETING_ITEM_KINDS)
export type MeetingItemKind = typeof MeetingItemKind.Type

export const MeetingItem = Schema.Struct({
  id: Id,
  meetingId: Id,
  kind: MeetingItemKind,
  text: Schema.String,
  owner: Schema.NullOr(Schema.String), // a participant name, or null for "unassigned"
  due: Schema.NullOr(Millis),
  segments: Schema.Array(Schema.Number.check(Schema.isInt())), // the `[#seq]` it came from
  proposal: Schema.NullOr(Schema.String), // what Zorel would create for it ("Criar lembrete para 22/12 às 09:00"): a first draft, the agent refines it on accept
  status: Schema.Literals(["open", "accepted", "dismissed"]), // what the person did with it
  source: Schema.Literals(["model", "voice", "chat"]) // the model, or the person asking Zorel aloud or in the Meet chat
}).annotate({ identifier: "MeetingItem" })
export type MeetingItem = typeof MeetingItem.Type

export const MeetingItemsAccept = Schema.Struct({ ids: Schema.Array(Id).check(Schema.isMinLength(1), Schema.isMaxLength(50)) })
export const MeetingItemsStatus = Schema.Struct({ ids: Schema.Array(Id).check(Schema.isMinLength(1), Schema.isMaxLength(50)), status: Schema.Literals(["open", "dismissed"]) })
/** A meeting with points still waiting for the person: what Notifications lists. */
export const MeetingPending = Schema.Struct({ meetingId: Id, title: Schema.String, open: Schema.Number.check(Schema.isInt()) }).annotate({ identifier: "MeetingPending" })
export type MeetingPending = typeof MeetingPending.Type

// A participant name from the page: one line, no control characters, 80 characters at most (M8).
export const NAME_MAX = 80
export const cleanName = (raw: string): string => {
  const one = raw.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ").replace(/\s+/g, " ").trim()
  return [...one].slice(0, NAME_MAX).join("").trim()
}

// A meeting link as one key, so two people asking for the same call get one bot (M14). Only Google Meet in V1:
// `https://meet.google.com/abc-defg-hij` (query and case ignored), else undefined.
export const meetingKey = (link: string): string | undefined => {
  let url: URL
  try {
    url = new URL(link.trim())
  } catch {
    return undefined
  }
  if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "meet.google.com") return undefined
  const code = /^\/([a-z]{3}-[a-z]{4}-[a-z]{3})\/?$/i.exec(url.pathname)?.[1]
  return code ? `google-meet:${code.toLowerCase()}` : undefined
}

export const MEETING_TITLE_MAX = 200

// FR-001. Per-caller: a meeting is its person's alone (anyone else: not found). The link goes in and never comes back out.
export const NewMeetingCall = Schema.Struct({
  url: Schema.String.check(Schema.isMaxLength(2000)),
  agentId: Schema.optionalKey(Id),
  title: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(MEETING_TITLE_MAX)))
}).annotate({ identifier: "NewMeetingCall" })
export type NewMeetingCall = typeof NewMeetingCall.Type

export const MeetingRename = Schema.Struct({ title: Schema.String.check(Schema.isMaxLength(MEETING_TITLE_MAX), Schema.isPattern(/\S/)) })

export const SEGMENT_PAGE = 500
/** These engines support a text-only turn without an agent's native tools. */
export const meetingNotesModel = ({ provider, kind }: { provider: string; kind: string }) =>
  kind === "api" || provider === "claude-cli" || provider === "codex-cli"

/** The model "Revise with AI" and the generated notes start with when the person chose none: the same order as the agent builder
 *  (Claude Code's Sonnet, else a Codex model, else a ready subscription model, else any ready one that can write notes). */
export const meetingNotesDefaultModel = (models: ReadonlyArray<{ id: string; provider: string; kind: string; available: boolean }>): string | undefined => {
  const ready = models.filter((m) => m.available && meetingNotesModel(m) && !m.id.endsWith("…"))
  return (ready.find((m) => m.id === "claude-cli/sonnet") ?? ready.find((m) => m.id.startsWith("codex-cli/")) ?? ready.find((m) => m.kind === "subscription") ?? ready[0])?.id
}

export const MEETING_NOTES_MAX = 24_000
const Markdown = Schema.String.check(Schema.isMaxLength(MEETING_NOTES_MAX))
export const MeetingNotes = Schema.Struct({ markdown: Markdown })
export const MeetingNotesUpdate = Schema.Struct({ markdown: Markdown, previous: Schema.NullOr(Markdown) })
export const MeetingNotesRevision = Schema.Struct({
  markdown: Markdown,
  instruction: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2000)),
  model: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))
})
export type MeetingNotesUpdate = typeof MeetingNotesUpdate.Type
export type MeetingNotesRevision = typeof MeetingNotesRevision.Type
const MeetingNotesFailureReason = Schema.Union([
  FailureReason,
  Schema.Literals(["invalid_request", "invalid_response", "provider_error"])
])
export type MeetingNotesFailureReason = typeof MeetingNotesFailureReason.Type
export class MeetingNotesRevisionFailed extends Schema.Error<MeetingNotesRevisionFailed>("zorel/MeetingNotesRevisionFailed")({
  _tag: Schema.tag("MeetingNotesRevisionFailed"),
  reason: MeetingNotesFailureReason,
  until: Schema.NullOr(Millis)
}, { httpApiStatus: 422 }) {}
export class MeetingNotesConflict extends Schema.Error<MeetingNotesConflict>("zorel/MeetingNotesConflict")({
  _tag: Schema.tag("MeetingNotesConflict"),
  markdown: Schema.NullOr(Markdown)
}, { httpApiStatus: 409 }) {}
export const MeetingDetail = Schema.Struct({
  meeting: Meeting,
  segments: Schema.Array(Segment), // from `from`, at most SEGMENT_PAGE
  items: Schema.Array(MeetingItem),
  notesMarkdown: Schema.optionalKey(Schema.NullOr(Markdown)),
  notesStatus: Schema.optionalKey(Schema.Literals(["generating", "failed"])) // the notes are being written by a model, or the last try failed
}).annotate({ identifier: "MeetingDetail" })
export type MeetingDetail = typeof MeetingDetail.Type

// The speech models the bot can transcribe with: two that run on this server, and OpenRouter (the audio is sent to it). The first is the default.
export const MEETING_SPEECH_MODELS = ["parakeet-v3", "whisper-turbo", "whisper-small", "whisper-base", "openrouter"] as const
export const MeetingSpeechModelId = Schema.Literals(MEETING_SPEECH_MODELS)
export type MeetingSpeechModelId = typeof MeetingSpeechModelId.Type
export const MeetingSpeechModel = Schema.Struct({
  id: MeetingSpeechModelId,
  sizeMb: Schema.Number,
  installed: Schema.Boolean, // a cloud model counts as installed once its key is set
  cloud: Schema.optionalKey(Schema.Boolean),
  downloading: Schema.Boolean,
  progress: Schema.optionalKey(Schema.Number), // 0 to 1 while downloading
  failed: Schema.optionalKey(Schema.Boolean)
}).annotate({ identifier: "MeetingSpeechModel" })
export const MeetingSettings = Schema.Struct({
  enabled: Schema.Boolean,
  canEdit: Schema.Boolean,
  accountConfigured: Schema.optionalKey(Schema.Boolean),
  accountNeedsSignIn: Schema.optionalKey(Schema.Boolean),
  speechModel: Schema.optionalKey(MeetingSpeechModelId),
  speechModels: Schema.optionalKey(Schema.Array(MeetingSpeechModel)),
  summaryModel: Schema.optionalKey(Schema.NullOr(Schema.String)),
  openRouterModel: Schema.optionalKey(Schema.NullOr(Schema.String)), // the OpenRouter model that transcribes: always the person's choice
  autoNotes: Schema.optionalKey(Schema.Boolean) // write the notes and points when a meeting ends (on unless turned off)
}).annotate({ identifier: "MeetingSettings" })
// A model of OpenRouter's catalog that takes audio in and gives text back. `audioPrice`: USD per million audio tokens.
export const OpenRouterAudioModel = Schema.Struct({ id: Schema.String, name: Schema.String, audioPrice: Schema.NullOr(Schema.Number), recommended: Schema.optionalKey(Schema.Boolean) }).annotate({ identifier: "OpenRouterAudioModel" })
export type OpenRouterAudioModel = typeof OpenRouterAudioModel.Type
// Dictation in the message box: the speech models that run on this machine, the one it would use first. `canDownload`: an administrator.
export const Dictation = Schema.Struct({ ready: Schema.Boolean, canDownload: Schema.Boolean, models: Schema.Array(MeetingSpeechModel) }).annotate({ identifier: "Dictation" })
export type Dictation = typeof Dictation.Type
export const DICTATION_MAX_SECONDS = 300
// 16 kHz mono 16-bit PCM in base64: 32,000 bytes a second, four characters for every three.
const DictationAudio = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(Math.ceil(((DICTATION_MAX_SECONDS + 5) * 32_000 * 4) / 3)))
export const DictationText = Schema.Struct({ text: Schema.String }).annotate({ identifier: "DictationText" })
export const MeetingBrowserCheck = Schema.Struct({
  status: Schema.Literals(["ready", "browser_unavailable", "sandbox_unavailable"])
}).annotate({ identifier: "MeetingBrowserCheck" })

// The link is not a Meet call, or the person asked for one that is not theirs; a call already live for another person; no room.
export class MeetingStartConflict extends Schema.Error<MeetingStartConflict>("zorel/MeetingStartConflict")({
  _tag: Schema.tag("MeetingStartConflict"),
  reason: Schema.Literals(["already_active", "limit_reached", "signin_required", "retry_unavailable"])
}, { httpApiStatus: 409 }) {}

export const MeetingsGroup = HttpApiGroup.make("meetings")
  .add(HttpApiEndpoint.get("settings", "/api/settings/meetings", { success: MeetingSettings }))
  .add(HttpApiEndpoint.put("setSettings", "/api/settings/meetings", { payload: Schema.Struct({ enabled: Schema.optionalKey(Schema.Boolean), speechModel: Schema.optionalKey(MeetingSpeechModelId), summaryModel: Schema.optionalKey(Schema.NullOr(Schema.String)), openRouterModel: Schema.optionalKey(Schema.NullOr(Schema.String)), autoNotes: Schema.optionalKey(Schema.Boolean) }), success: MeetingSettings, error: HttpApiError.Forbidden }))
  .add(HttpApiEndpoint.get("openRouterAudioModels", "/api/settings/meetings/openrouter-models", { success: Schema.Array(OpenRouterAudioModel), error: [HttpApiError.Forbidden, HttpApiError.ServiceUnavailable] }))
  .add(HttpApiEndpoint.post("downloadSpeechModel", "/api/settings/meetings/models/:id", { params: Schema.Struct({ id: MeetingSpeechModelId }), success: MeetingSettings, error: HttpApiError.Forbidden }))
  .add(HttpApiEndpoint.delete("removeSpeechModel", "/api/settings/meetings/models/:id", { params: Schema.Struct({ id: MeetingSpeechModelId }), error: [HttpApiError.Forbidden, HttpApiError.Conflict] }))
  .add(HttpApiEndpoint.get("dictation", "/api/dictation", { success: Dictation }))
  .add(HttpApiEndpoint.post("dictate", "/api/dictation", { payload: Schema.Struct({ audio: DictationAudio }), success: DictationText, error: [HttpApiError.Conflict, HttpApiError.ServiceUnavailable] })) // Conflict: no model downloaded
  .add(HttpApiEndpoint.post("checkBrowser", "/api/settings/meetings/browser", { success: MeetingBrowserCheck, error: HttpApiError.Forbidden }))
  .add(HttpApiEndpoint.get("list", "/api/meetings", { success: Schema.Array(Meeting) }))
  .add(HttpApiEndpoint.post("start", "/api/meetings", { payload: NewMeetingCall, success: Meeting, error: [HttpApiError.BadRequest, MeetingStartConflict] }))
  .add(HttpApiEndpoint.get("get", "/api/meetings/:id", { params: Schema.Struct({ id: Id }), query: { from: Schema.optionalKey(Schema.NumberFromString) }, success: MeetingDetail, error: HttpApiError.NotFound }))
  .add(HttpApiEndpoint.put("rename", "/api/meetings/:id/title", { params: Schema.Struct({ id: Id }), payload: MeetingRename, success: Meeting, error: HttpApiError.NotFound }))
  .add(HttpApiEndpoint.put("saveNotes", "/api/meetings/:id/notes", { params: Schema.Struct({ id: Id }), payload: MeetingNotesUpdate, success: MeetingNotes, error: [HttpApiError.NotFound, MeetingNotesConflict] }))
  .add(HttpApiEndpoint.post("reviseNotes", "/api/meetings/:id/notes/revise", { params: Schema.Struct({ id: Id }), payload: MeetingNotesRevision, success: MeetingNotes, error: [HttpApiError.NotFound, MeetingNotesRevisionFailed] }))
  .add(HttpApiEndpoint.post("generateNotes", "/api/meetings/:id/notes/generate", { params: Schema.Struct({ id: Id }), payload: Schema.Struct({ model: Schema.optionalKey(Schema.String) }), success: MeetingDetail, error: [HttpApiError.NotFound, HttpApiError.Conflict, MeetingNotesRevisionFailed] }))
  .add(HttpApiEndpoint.post("extractItems", "/api/meetings/:id/items/extract", { params: Schema.Struct({ id: Id }), payload: Schema.Struct({ model: Schema.optionalKey(Schema.String) }), success: MeetingDetail, error: [HttpApiError.NotFound, HttpApiError.Conflict, MeetingNotesRevisionFailed] }))
  .add(HttpApiEndpoint.post("acceptItems", "/api/meetings/:id/items/accept", { params: Schema.Struct({ id: Id }), payload: MeetingItemsAccept, success: Schema.Struct({ suggestionId: Id }), error: [HttpApiError.NotFound, HttpApiError.BadRequest] }))
  .add(HttpApiEndpoint.put("setItemsStatus", "/api/meetings/:id/items/status", { params: Schema.Struct({ id: Id }), payload: MeetingItemsStatus, success: MeetingDetail, error: HttpApiError.NotFound }))
  .add(HttpApiEndpoint.get("pendingItems", "/api/meeting-items/pending", { success: Schema.Array(MeetingPending) }))
  .add(HttpApiEndpoint.post("retry", "/api/meetings/:id/retry", { params: Schema.Struct({ id: Id }), success: Meeting, error: [HttpApiError.NotFound, HttpApiError.BadRequest, MeetingStartConflict] }))
  .add(HttpApiEndpoint.delete("removeRecord", "/api/meetings/:id/record", { params: Schema.Struct({ id: Id }), error: [HttpApiError.NotFound, HttpApiError.Conflict] }))
  .add(HttpApiEndpoint.delete("leave", "/api/meetings/:id", { params: Schema.Struct({ id: Id }), error: HttpApiError.NotFound }))
