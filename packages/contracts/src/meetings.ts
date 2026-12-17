// Spec 049: the meeting bot's contracts. The names are prefixed because `Meeting*` and `FailureReason` already mean
// something else here (the Agenda's calendar events, a turn's failure). Everything said in a call and every
// participant name is untrusted data (M8): `cleanName` is how a name from the page becomes one safe line.
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiError, HttpApiGroup } from "effect/http-api"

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
  "bot_blocked",
  "notice_unconfirmed",
  "chat_lost",
  "media_unreachable",
  "page_not_recognised",
  "worker_lost",
  "time_limit",
  "limit_reached",
  "unavailable", // this server has no way to join this kind of call (yet), or an admin turned it off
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
  segments: Schema.Array(Schema.Number.check(Schema.isInt())) // the `[#seq]` it came from
}).annotate({ identifier: "MeetingItem" })
export type MeetingItem = typeof MeetingItem.Type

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

// FR-001. Per-caller: a meeting is its person's alone (anyone else: not found). The link goes in and never comes back out.
export const NewMeetingCall = Schema.Struct({
  url: Schema.String.check(Schema.isMaxLength(2000)),
  agentId: Schema.optionalKey(Id),
  title: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(200)))
}).annotate({ identifier: "NewMeetingCall" })
export type NewMeetingCall = typeof NewMeetingCall.Type

export const SEGMENT_PAGE = 500
export const MeetingDetail = Schema.Struct({
  meeting: Meeting,
  segments: Schema.Array(Segment), // from `from`, at most SEGMENT_PAGE
  items: Schema.Array(MeetingItem)
}).annotate({ identifier: "MeetingDetail" })
export type MeetingDetail = typeof MeetingDetail.Type

// The link is not a Meet call, or the person asked for one that is not theirs; a call already live for another person; no room.
export const MeetingsGroup = HttpApiGroup.make("meetings")
  .add(HttpApiEndpoint.get("list", "/api/meetings", { success: Schema.Array(Meeting) }))
  .add(HttpApiEndpoint.post("start", "/api/meetings", { payload: NewMeetingCall, success: Meeting, error: [HttpApiError.BadRequest, HttpApiError.Conflict] }))
  .add(HttpApiEndpoint.get("get", "/api/meetings/:id", { params: Schema.Struct({ id: Id }), query: { from: Schema.optionalKey(Schema.NumberFromString) }, success: MeetingDetail, error: HttpApiError.NotFound }))
  .add(HttpApiEndpoint.delete("leave", "/api/meetings/:id", { params: Schema.Struct({ id: Id }), error: HttpApiError.NotFound }))
