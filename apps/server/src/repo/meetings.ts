import { MEETING_STATES, type MeetingEnding, type MeetingFailure, type MeetingState } from "@zorel/contracts"
import { and, asc, desc, eq, gte, inArray, isNull, notInArray, sql } from "drizzle-orm"
import { Effect } from "effect"
import { meetingItems, meetingRules, meetings, meetingSegments } from "../schema"
import { now } from "./shared"
import type { Core } from "./core"

// States a call never leaves: a meeting in any other one when the server boots was cut short (spec 049, T101).
const FINAL = ["ended", "failed", "interrupted", "idle"] as const satisfies ReadonlyArray<MeetingState>
const LIVE = MEETING_STATES.filter((s) => !(FINAL as ReadonlyArray<string>).includes(s))

export type NewMeetingRow = { personId: string; agentId?: string | null; title?: string; urlSealed: string; keyHash: string }
export type SegmentRow = { seq: number; startMs: number; endMs: number; speaker: string | null; text: string; gap: boolean }

export const meetingsRepo = ({ db, first }: Core) => ({
  // ---------- meetings (spec 049): the link arrives sealed, only its hash is searchable ----------
  addMeeting: (input: NewMeetingRow) =>
    Effect.orDie(
      db
        .insert(meetings)
        .values({ id: crypto.randomUUID(), platform: "google-meet", state: "idle", createdAt: now(), agentId: null, title: "", ...input })
        .returning()
        .pipe(Effect.map((rows) => rows[0]!))
    ),
  meeting: (id: string) => Effect.orDie(db.select().from(meetings).where(eq(meetings.id, id)).pipe(Effect.map(first))),
  // A person's meetings, newest first.
  meetingsOf: (personId: string, limit = 50) => Effect.orDie(db.select().from(meetings).where(eq(meetings.personId, personId)).orderBy(desc(meetings.createdAt)).limit(limit)),
  // The live meeting for this link on this server, if any (M14: one bot per meeting).
  liveMeetingByKey: (keyHash: string) =>
    Effect.orDie(db.select().from(meetings).where(and(eq(meetings.keyHash, keyHash), inArray(meetings.state, LIVE))).pipe(Effect.map(first))),
  setMeetingState: (id: string, state: MeetingState, extra: { failure?: MeetingFailure | null; ending?: MeetingEnding | null; startedAt?: number; endedAt?: number } = {}) =>
    Effect.orDie(db.update(meetings).set({ state, ...extra }).where(eq(meetings.id, id)).pipe(Effect.asVoid)),
  renameMeeting: (id: string, title: string) => Effect.orDie(db.update(meetings).set({ title }).where(eq(meetings.id, id)).pipe(Effect.asVoid)),
  saveMeetingNotes: (id: string, previous: string | null, markdown: string) =>
    Effect.orDie(db.update(meetings).set({ notesMarkdown: markdown }).where(and(
      eq(meetings.id, id),
      previous === null ? isNull(meetings.notesMarkdown) : eq(meetings.notesMarkdown, previous)
    )).returning({ markdown: meetings.notesMarkdown }).pipe(Effect.map((rows) => rows.length > 0))),
  // At boot: every meeting not in a final state becomes `interrupted`. The bot does not rejoin on its own.
  interruptLiveMeetings: () =>
    Effect.orDie(
      db
        .update(meetings)
        .set({ state: "interrupted", endedAt: now() })
        .where(notInArray(meetings.state, [...FINAL]))
        .returning({ id: meetings.id })
        .pipe(Effect.map((rows) => rows.map((r) => r.id)))
    ),
  deleteMeeting: (id: string) => Effect.orDie(db.delete(meetings).where(eq(meetings.id, id)).pipe(Effect.asVoid)), // segments and items cascade
  // ---------- transcript: written before the audio chunk is released ----------
  addSegment: (meetingId: string, s: SegmentRow) => Effect.orDie(db.insert(meetingSegments).values({ meetingId, ...s }).onConflictDoNothing().pipe(Effect.asVoid)),
  segmentsOf: (meetingId: string, fromSeq = 0) =>
    Effect.orDie(db.select().from(meetingSegments).where(and(eq(meetingSegments.meetingId, meetingId), gte(meetingSegments.seq, fromSeq))).orderBy(asc(meetingSegments.seq))),
  // ---------- items ----------
  setMeetingItems: (meetingId: string, items: ReadonlyArray<{ kind: "decision" | "action" | "question" | "risk"; text: string; owner: string | null; due: number | null; segments: ReadonlyArray<number>; proposal?: string | null }>) =>
    Effect.orDie(
      db.transaction((tx) =>
        Effect.gen(function* () {
          yield* tx.delete(meetingItems).where(and(eq(meetingItems.meetingId, meetingId), eq(meetingItems.source, "model"))) // what was asked aloud or in the chat stays
          if (items.length > 0) yield* tx.insert(meetingItems).values(items.map((i) => ({ id: crypto.randomUUID(), meetingId, ...i, segments: JSON.stringify(i.segments) })))
        })
      )
    ),
  // A point asked for in the call itself ("Zorel, ..." aloud or "@zorel" in the Meet chat).
  addMeetingItem: (meetingId: string, item: { kind: "decision" | "action" | "question" | "risk"; text: string; owner: string | null; segments: ReadonlyArray<number>; source: "voice" | "chat" }) =>
    Effect.orDie(db.insert(meetingItems).values({ id: crypto.randomUUID(), meetingId, due: null, ...item, segments: JSON.stringify(item.segments) }).pipe(Effect.asVoid)),
  meetingItemsOf: (meetingId: string) =>
    Effect.orDie(db.select().from(meetingItems).where(eq(meetingItems.meetingId, meetingId)).pipe(Effect.map((rows) => rows.map((r) => ({ ...r, segments: JSON.parse(r.segments) as number[] }))))),
  setMeetingItemsStatus: (meetingId: string, ids: ReadonlyArray<string>, status: "open" | "accepted" | "dismissed") =>
    Effect.orDie(db.update(meetingItems).set({ status }).where(and(eq(meetingItems.meetingId, meetingId), inArray(meetingItems.id, [...ids]))).pipe(Effect.asVoid)),
  // The person's meetings that still have an open action or question: what Notifications lists.
  meetingsWithOpenItems: (personId: string) =>
    Effect.orDie(
      db.select({ meetingId: meetings.id, title: meetings.title, open: sql<number>`count(*)` })
        .from(meetingItems).innerJoin(meetings, eq(meetings.id, meetingItems.meetingId))
        .where(and(eq(meetings.personId, personId), eq(meetingItems.status, "open"), inArray(meetingItems.kind, ["action", "question"])))
        .groupBy(meetings.id).orderBy(desc(meetings.createdAt)).limit(20)
    ),
  // ---------- Agenda rules (M9) ----------
  setMeetingRule: (personId: string, eventId: string, rule: "manual" | "ask_before" | "auto_with_others") =>
    Effect.orDie(db.insert(meetingRules).values({ personId, eventId, rule }).onConflictDoUpdate({ target: [meetingRules.personId, meetingRules.eventId], set: { rule } }).pipe(Effect.asVoid)),
  // The rule for one event, else the person's default, else `manual`.
  meetingRuleFor: (personId: string, eventId: string) =>
    Effect.orDie(
      db
        .select()
        .from(meetingRules)
        .where(and(eq(meetingRules.personId, personId), inArray(meetingRules.eventId, ["", eventId])))
        .pipe(Effect.map((rows) => (rows.find((r) => r.eventId === eventId) ?? rows.find((r) => r.eventId === ""))?.rule ?? ("manual" as const)))
    )
})
