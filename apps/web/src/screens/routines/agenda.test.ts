import { describe, expect, test } from "vitest"
import { agenda, statusOf, type RoutineLike } from "./agenda"
import { DAY_MS, todayAt } from "../agenda/time"

const routine = (id: string, enabled: boolean, next: number | null, token: boolean): RoutineLike & { name: string } => ({
  id, name: id, enabled, onDayStart: false, nextRunAt: next, dayRanOn: null, watch: null, token: token ? "t" : null
})

describe("agenda", () => {
  test("a routine is paused when off and waiting only when on", () => {
    expect(statusOf(false, true)).toBe("paused")
    expect(statusOf(true, true)).toBe("waiting")
    expect(statusOf(true, false)).toBe("active")
  })

  test("the list puts what needs attention first, then the active ones soonest first (events, on demand), then the paused", () => {
    const now = todayAt(Date.now(), 6 * 60) // 06:00 today
    const rs = [
      routine("tomorrow", true, now + DAY_MS, false),
      routine("off", false, now + 60_000, false),
      routine("hook", true, null, true),
      routine("soon", true, now + 60_000, false),
      routine("hand", true, null, false),
      routine("broken", true, now + DAY_MS, false)
    ]
    const groups = agenda(rs, now, 9 * 60, (r) => r.id === "broken" || r.id === "off")
    expect(groups.map((g) => [g.group, g.slots.map((s) => s.routine.name)])).toEqual([["attention", ["broken"]], ["active", ["soon", "tomorrow", "hook", "hand"]], ["paused", ["off"]]])
  })

  test("when my day starts, the usual start today, or tomorrow once it ran or passed", () => {
    const now = todayAt(Date.now(), 6 * 60)
    const day = { ...routine("day", true, null, false), onDayStart: true }
    expect(agenda([day], now, 9 * 60)[0]?.slots[0]?.at).toBe(todayAt(now, 9 * 60))
    expect(agenda([day], now, 5 * 60)[0]?.slots[0]?.at).toBe(todayAt(now, 5 * 60) + DAY_MS)
  })
})
