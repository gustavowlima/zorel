// Spec 033: calendar → signals → detectors → suggestions, with a fake calendar (never real Google).
import { expect, test } from "bun:test"
import type { AgendaItem } from "@zorel/contracts"
import { Effect } from "effect"
import { Store } from "./db.ts"
import { meetingEnded } from "./detectors/meeting-ended.ts"
import { meetingSoon } from "./detectors/meeting-soon.ts"
import { HOUR, type Signal } from "./detectors/types.ts"
import { calendarSignals, scanAll, startText } from "./suggestions.ts"

const NOW = Math.floor(Date.now() / HOUR) * HOUR // whole hour, so 1h later reads hh:00; suggestionsOf checks expiry with the real clock
const ctx = { now: NOW, zone: "UTC" }
const ana = { email: "ana@x.com", name: "Ana" }
const meeting = (id: string, start: number, end: number, people: NonNullable<AgendaItem["people"]> = [ana], extra: Partial<AgendaItem> = {}): AgendaItem => ({ id, kind: "meeting", title: `M ${id}`, start, end, people, ...extra })
const sig = (kind: string, m: AgendaItem): Signal => ({ id: `s-${m.id}`, source: "google-calendar", kind, key: m.id, at: kind === "event.upcoming" ? m.start : m.end, payload: { title: m.title, start: m.start, end: m.end, people: m.people ?? [], link: "https://meet/x" } })

test("meeting_soon: others, starting within 2h; expires at the start; brief asks for an agenda", () => {
  const soon = meeting("a", NOW + HOUR, NOW + 2 * HOUR)
  const out = meetingSoon([sig("event.upcoming", soon), sig("event.upcoming", meeting("far", NOW + 3 * HOUR, NOW + 4 * HOUR)), sig("event.upcoming", meeting("alone", NOW + HOUR, NOW + 2 * HOUR, []))], ctx)
  expect(out.length).toBe(1)
  expect(out[0]!.title).toBe(`Preparar a reunião: M a (${String(new Date(NOW + HOUR).getUTCHours()).padStart(2, "0")}:00)`)
  expect(out[0]!.expiresAt).toBe(soon.start)
  expect(out[0]!.sourceKey).toBe("a:meeting_soon")
  expect(out[0]!.brief).toContain("Ana <ana@x.com>")
  expect(out[0]!.brief).toContain("https://meet/x")
  expect(out[0]!.brief).toContain("Prepare an agenda")
})

test("meeting_ended: ended in the last 2h with others; expires 12h after the end", () => {
  const ended = meeting("b", NOW - 2 * HOUR, NOW - HOUR)
  const out = meetingEnded([sig("event.ended", ended), sig("event.ended", meeting("old", NOW - 5 * HOUR, NOW - 3 * HOUR))], ctx)
  expect(out.map((c) => c.title)).toEqual(["Registrar decisões de M b"])
  expect(out[0]!.expiresAt).toBe(ended.end + 12 * HOUR)
  expect(out[0]!.brief).toContain("decisions and next steps")
})

test("calendar signals: self left out of people, declined skipped, running meeting gives none", () => {
  const me = { email: "me@x.com", answer: "accepted" }
  const out = calendarSignals([meeting("u", NOW + HOUR, NOW + 2 * HOUR, [me, ana]), meeting("d", NOW + HOUR, NOW + 2 * HOUR, [{ ...me, answer: "declined" }, ana]), meeting("now", NOW - HOUR, NOW + HOUR)], "me@x.com", NOW)
  expect(out.map((s) => [s.key, s.kind])).toEqual([["u", "event.upcoming"]])
  expect(out[0]!.payload.people).toEqual([ana])
})

test("start message: title then brief (or detail)", () => {
  expect(startText({ title: "T", detail: "d", brief: "B" })).toBe("T\n\nB")
  expect(startText({ title: "T", detail: "d", brief: "" })).toBe("T\n\nd")
})

test("runner: per person, disabled and unconnected skipped, deduped, hidden stays hidden, expired leave", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const store = yield* Store
        yield* store.setPreference("suggestions:ana", "1")
        yield* store.setPreference("suggestions:bia", "1")
        yield* store.setPreference("suggestions:caio", "0")
        const read: string[] = []
        const items: Record<string, AgendaItem[]> = { ana: [meeting("a1", NOW + HOUR, NOW + 2 * HOUR)], bia: [meeting("b1", NOW - 2 * HOUR, NOW - HOUR)], caio: [meeting("c1", NOW + HOUR, NOW + 2 * HOUR)] }
        const cal = {
          status: (p: string) => ({ connected: p !== "dan", email: `${p}@me.com` }),
          meetings: (p: string) =>
            Effect.sync(() => {
              read.push(p)
              return { account: null, items: items[p] ?? [] }
            })
        }
        yield* store.setPreference("suggestions:dan", "1")
        yield* scanAll(store, cal, NOW)
        expect(read.sort()).toEqual(["ana", "bia"]) // caio is off, dan isn't connected
        const [a] = yield* store.suggestionsOf("ana")
        expect(a!.kind).toBe("meeting_soon")
        expect((yield* store.suggestionsOf("bia")).map((s) => s.kind)).toEqual(["meeting_ended"])
        expect(yield* store.suggestionsOf("caio")).toEqual([])
        yield* store.setSuggestion(a!.id, { state: "hidden" })
        yield* scanAll(store, cal, NOW + 60_000)
        expect(yield* store.suggestionsOf("ana")).toEqual([]) // hidden stays hidden
        expect((yield* store.suggestionsOf("bia")).length).toBe(1) // not made twice
        expect((yield* store.signalsOf("ana", 0)).length).toBe(1)
      }).pipe(Effect.provide(Store.layer(":memory:")))
    )
  ))

test("expired suggestions drop out of the list", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const store = yield* Store
        yield* store.addSuggestion({ ownerId: "ana", connector: "G", source: "g", kind: "meeting_soon", sourceKey: "k", title: "t", detail: "", expiresAt: Date.now() - 1 })
        expect(yield* store.suggestionsOf("ana")).toEqual([])
      }).pipe(Effect.provide(Store.layer(":memory:")))
    )
  ))
