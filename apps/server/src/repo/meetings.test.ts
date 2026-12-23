import { expect, test } from "bun:test"
import { Effect } from "effect"
import { Store } from "../db"

const run = <A>(f: (r: typeof Store.Service) => Effect.Effect<A>) =>
  Effect.runPromise(Effect.scoped(Effect.gen(function* () { return yield* f(yield* Store) }).pipe(Effect.provide(Store.layer(":memory:")))))

test("a meeting keeps its transcript in order; deleting it takes segments and items along", () =>
  run((r) => Effect.gen(function* () {
    const m = yield* r.addMeeting({ personId: "ana", urlSealed: "sealed", keyHash: "k1" })
    expect(m.state).toBe("idle")
    yield* r.addSegment(m.id, { seq: 1, startMs: 5, endMs: 9, speaker: null, text: "dois", gap: false })
    yield* r.addSegment(m.id, { seq: 0, startMs: 0, endMs: 5, speaker: "Ana", text: "um", gap: false })
    yield* r.addSegment(m.id, { seq: 0, startMs: 0, endMs: 5, speaker: "Ana", text: "um de novo", gap: false }) // same piece twice: kept once
    expect((yield* r.segmentsOf(m.id)).map((s) => s.text)).toEqual(["um", "dois"])
    expect((yield* r.segmentsOf(m.id, 1)).map((s) => s.seq)).toEqual([1])
    yield* r.setMeetingItems(m.id, [{ kind: "action", text: "enviar", owner: null, due: null, segments: [1] }])
    expect((yield* r.meetingItemsOf(m.id))[0]!.segments).toEqual([1])
    expect(yield* r.saveMeetingNotes(m.id, null, "## First")).toBe(true)
    expect(yield* r.saveMeetingNotes(m.id, null, "Stale edit")).toBe(false)
    expect(yield* r.saveMeetingNotes(m.id, "## First", "## Revised")).toBe(true)
    expect((yield* r.meeting(m.id))?.notesMarkdown).toBe("## Revised")
    expect((yield* r.meetingItemsOf(m.id))[0]?.text).toBe("enviar")
    yield* r.deleteMeeting(m.id)
    expect(yield* r.segmentsOf(m.id)).toEqual([])
    expect(yield* r.meetingItemsOf(m.id)).toEqual([])
  })))

test("boot turns every call not in a final state into `interrupted`; one live meeting per link", () =>
  run((r) => Effect.gen(function* () {
    const live = yield* r.addMeeting({ personId: "ana", urlSealed: "s", keyHash: "k" })
    const done = yield* r.addMeeting({ personId: "ana", urlSealed: "s", keyHash: "k2" })
    yield* r.setMeetingState(live.id, "in_call", { startedAt: 1 })
    yield* r.setMeetingState(done.id, "ended", { ending: "asked", endedAt: 2 })
    expect((yield* r.liveMeetingByKey("k"))?.id).toBe(live.id)
    expect(yield* r.liveMeetingByKey("k2")).toBeUndefined()
    expect(yield* r.interruptLiveMeetings()).toEqual([live.id])
    expect((yield* r.meeting(live.id))!.state).toBe("interrupted")
    expect((yield* r.meeting(done.id))!.state).toBe("ended")
    expect(yield* r.liveMeetingByKey("k")).toBeUndefined()
  })))

test("the Agenda rule: the event's own, else the person's default, else manual", () =>
  run((r) => Effect.gen(function* () {
    expect(yield* r.meetingRuleFor("ana", "e1")).toBe("manual")
    yield* r.setMeetingRule("ana", "", "ask_before")
    expect(yield* r.meetingRuleFor("ana", "e1")).toBe("ask_before")
    yield* r.setMeetingRule("ana", "e1", "auto_with_others")
    expect(yield* r.meetingRuleFor("ana", "e1")).toBe("auto_with_others")
    expect(yield* r.meetingRuleFor("bia", "e1")).toBe("manual")
  })))

test("points: extracting again replaces the model's, never what was asked in the call; status feeds Notifications", () =>
  run((r) => Effect.gen(function* () {
    const m = yield* r.addMeeting({ personId: "ana", urlSealed: "s", keyHash: "k" })
    const other = yield* r.addMeeting({ personId: "bia", urlSealed: "s", keyHash: "k2" })
    yield* r.setMeetingItems(m.id, [{ kind: "action", text: "model", owner: null, due: null, segments: [] }])
    yield* r.addMeetingItem(m.id, { kind: "action", text: "voice", owner: "Ana", segments: [2], source: "voice" })
    yield* r.addMeetingItem(other.id, { kind: "action", text: "bia's", owner: null, segments: [], source: "chat" })
    yield* r.setMeetingItems(m.id, [{ kind: "question", text: "model again", owner: null, due: null, segments: [] }])
    const items = yield* r.meetingItemsOf(m.id)
    expect(items.map((i) => [i.text, i.source, i.status]).sort()).toEqual([["model again", "model", "open"], ["voice", "voice", "open"]])
    expect((yield* r.meetingsWithOpenItems("ana")).map((x) => [x.meetingId, Number(x.open)])).toEqual([[m.id, 2]])
    const voice = items.find((i) => i.source === "voice")!
    yield* r.setMeetingItemsStatus(m.id, [voice.id], "accepted")
    yield* r.setMeetingItemsStatus(other.id, [voice.id], "dismissed") // another meeting's id: untouched
    expect((yield* r.meetingItemsOf(m.id)).find((i) => i.id === voice.id)!.status).toBe("accepted")
    expect((yield* r.meetingsWithOpenItems("ana"))[0]!.open).toBe(1)
    yield* r.setMeetingItemsStatus(m.id, items.map((i) => i.id), "dismissed")
    expect(yield* r.meetingsWithOpenItems("ana")).toEqual([])
    expect((yield* r.meetingsWithOpenItems("bia"))[0]!.open).toBe(1)
  })))
