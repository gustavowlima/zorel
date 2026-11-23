import { expect, test } from "bun:test"
import type { Routine } from "@zorel/contracts"
import { type DayWords, scheduleOf } from "./routine-schedule.ts"

const words: DayWords = { everyDay: "every day", weekdays: "Monday to Friday" }
const routine = (over: Partial<Routine>): Routine => ({ cron: null, schedule: null, onDayStart: false, watch: null, token: null, ...over }) as Routine
const en = (r: Partial<Routine>) => scheduleOf(routine(r), "en-US", words)

test("a weekly cron reads its days and its time, in words", () => {
  expect(en({ cron: "30 9 * * 1-5" })).toEqual({ kind: "weekly", vars: { days: "Monday to Friday", time: "09:30" } })
  expect(en({ cron: "0 18 * * 1,3,5" })).toEqual({ kind: "weekly", vars: { days: "Monday, Wednesday, Friday", time: "18:00" } })
  expect(en({ cron: "15 7 * * *" })).toEqual({ kind: "weekly", vars: { days: "every day", time: "07:15" } })
  expect(en({ cron: "0 9 * * 7" })).toEqual({ kind: "weekly", vars: { days: "Sunday", time: "09:00" } })
})

test("a cron it can't read is not guessed at: the routine runs only when pressed", () => {
  expect(en({ cron: "0 9 1 * *" })).toEqual({ kind: "hand" }) // a day of the month, not a weekly time
  expect(en({ cron: "61 9 * * 1" })).toEqual({ kind: "hand" })
  expect(en({ cron: "0 9 * * 5-1" })).toEqual({ kind: "hand" })
  expect(en({})).toEqual({ kind: "hand" })
})

test("what starts it: the day's start, new news, a monthly or one-time date, a call address", () => {
  expect(en({ onDayStart: true })).toEqual({ kind: "dayStart" })
  expect(en({ watch: { kind: "channel" } as unknown as Routine["watch"] })).toEqual({ kind: "arrives" })
  expect(en({ schedule: { kind: "monthly", day: 3, time: "08:30" } as unknown as Routine["schedule"] })).toEqual({
    kind: "monthly",
    vars: { day: "3", time: "08:30" }
  })
  expect(en({ schedule: { kind: "once", date: "2026-12-25", time: "10:00" } as unknown as Routine["schedule"] })).toEqual({
    kind: "once",
    vars: { date: "December 25, 2026" }
  })
  expect(en({ token: "abc" })).toEqual({ kind: "script" })
})
