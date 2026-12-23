import { expect, test } from "bun:test"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { type Body, CallFailed, makeMeetingBot, MeetingBot } from "./bot"

const run = <A, E>(name: string, f: () => Effect.Effect<A, E>) => test(name, () => Effect.runPromise(Effect.provide(f(), TestClock.layer())))

const rig = (opts: { limit?: number } = {}) =>
  Effect.gen(function* () {
    const log: string[] = []
    const bot = yield* makeMeetingBot({ ...opts, sink: { state: (id, state, extra) => Effect.sync(() => void log.push(`${id}:${state}${extra?.ending ? `/${extra.ending}` : ""}${extra?.failure ? `/${extra.failure}` : ""}`)) } })
    return { bot, log }
  })

// A call that joins, finds `others` people, and stays until its scope closes; `closed` says the scope closed.
const stays = (others: number, closed: { value: boolean }): Body => (ctl) =>
  Effect.gen(function* () {
    yield* Effect.addFinalizer(() => Effect.sync(() => { closed.value = true }))
    yield* ctl.setState("in_call")
    yield* ctl.people(others)
    yield* Effect.never
  })

run("a call that asks to leave ends `asked`, and its scope is closed", () => Effect.gen(function* () {
  const { bot, log } = yield* rig()
  const closed = { value: false }
  const call = yield* bot.start({ meetingId: "m1", personId: "ana", body: stays(2, closed) })
  yield* TestClock.adjust("1 second")
  expect(yield* bot.stop("m1")).toBe(true)
  expect(yield* call.done).toEqual({ state: "ended", ending: "asked" })
  expect(closed.value).toBe(true)
  expect(log).toEqual(["m1:joining", "m1:in_call", "m1:leaving", "m1:ended/asked"])
  expect(yield* bot.stop("m1")).toBe(false)
}))

run("over the limit a call is refused naming who holds the calls; the same meeting twice is refused too", () => Effect.gen(function* () {
  const { bot } = yield* rig({ limit: 1 })
  yield* bot.start({ meetingId: "m1", personId: "ana", body: stays(1, { value: false }) })
  const full = yield* Effect.flip(bot.start({ meetingId: "m2", personId: "bia", body: stays(1, { value: false }) }))
  expect(full).toMatchObject({ _tag: "LimitReached", limit: 1, holders: ["ana"] })
  expect(yield* Effect.flip(bot.start({ meetingId: "m1", personId: "bia", body: stays(1, { value: false }) }))).toMatchObject({ _tag: "AlreadyLive" })
  yield* bot.setLimit(2)
  yield* bot.start({ meetingId: "m2", personId: "bia", body: stays(1, { value: false }) })
  expect(bot.live().map((s) => s.meetingId)).toEqual(["m1", "m2"])
}))

run("it leaves 60 s after the last other person left, not before", () => Effect.gen(function* () {
  const { bot } = yield* rig()
  const closed = { value: false }
  const call = yield* bot.start({ meetingId: "m1", personId: "ana", body: stays(0, closed) })
  yield* TestClock.adjust("59 seconds")
  expect(closed.value).toBe(false)
  yield* TestClock.adjust("2 seconds")
  expect(yield* call.done).toEqual({ state: "ended", ending: "alone" })
  expect(closed.value).toBe(true)
}))

run("15 minutes without a word ends the call; a word starts the count again", () => Effect.gen(function* () {
  const { bot } = yield* rig()
  let ctl!: Parameters<Body>[0]
  const call = yield* bot.start({ meetingId: "m1", personId: "ana", body: (c) => Effect.gen(function* () { ctl = c; yield* c.setState("in_call"); yield* c.people(3); yield* Effect.never }) })
  yield* TestClock.adjust("14 minutes")
  yield* ctl.heard
  yield* TestClock.adjust("14 minutes")
  expect(bot.live()).toHaveLength(1)
  yield* TestClock.adjust("2 minutes")
  expect(yield* call.done).toEqual({ state: "ended", ending: "silence" })
}))

run("4 hours is the most a call lasts", () => Effect.gen(function* () {
  const { bot } = yield* rig()
  let ctl!: Parameters<Body>[0]
  const call = yield* bot.start({ meetingId: "m1", personId: "ana", body: (c) => Effect.gen(function* () { ctl = c; yield* c.setState("in_call"); yield* c.people(3); yield* Effect.never }) })
  for (let i = 0; i < 17; i++) { yield* TestClock.adjust("14 minutes"); yield* ctl.heard }
  yield* TestClock.adjust("3 minutes")
  expect(yield* call.done).toEqual({ state: "ended", ending: "time_limit" })
}))

run("a failure ends the call with its reason; a defect is `worker_lost`; the slot is free again", () => Effect.gen(function* () {
  const { bot, log } = yield* rig()
  const refused = yield* bot.start({ meetingId: "m1", personId: "ana", body: () => Effect.fail(new CallFailed({ reason: "refused" })) })
  expect(yield* refused.done).toEqual({ state: "failed", failure: "refused" })
  const crashed = yield* bot.start({ meetingId: "m2", personId: "ana", body: () => Effect.die("boom") })
  expect(yield* crashed.done).toEqual({ state: "failed", failure: "worker_lost" })
  expect(bot.live()).toEqual([])
  expect(log).toContain("m1:failed/refused")
  yield* bot.idle
}))

run("the layer marks every call a boot found live as interrupted before any call starts", () => Effect.gen(function* () {
  const order: string[] = []
  const layer = MeetingBot.layer({ sink: { state: () => Effect.void }, interrupt: Effect.sync(() => {
    order.push("interrupted")
    return ["old"]
  }) })
  yield* Effect.scoped(Effect.gen(function* () { const bot = yield* MeetingBot; order.push(`live:${bot.live().length}`) }).pipe(Effect.provide(layer)))
  expect(order).toEqual(["interrupted", "live:0"])
}))
