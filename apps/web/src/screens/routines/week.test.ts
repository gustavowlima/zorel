import { describe, expect, test } from "vitest"
import { landing, lanes, moveCron, oncePassed, toldOf, weekCounts, weekly, weeklyCron, type RunLike } from "./week"

const run = (over: Partial<RunLike>): RunLike => ({ state: "done", outcome: null, deliveredAt: null, readAt: null, deliveryNote: null, held: false, ...over })

describe("week rules", () => {
  test("a time on some days reads back and forth", () => {
    expect(weekly("0 9 * * 1-5")).toEqual({ days: [1, 2, 3, 4, 5], h: 9, m: 0 })
    expect(weekly("30 18 * * *")).toEqual({ days: [0, 1, 2, 3, 4, 5, 6], h: 18, m: 30 })
    expect(weekly("0 9 * * 7")).toEqual({ days: [0], h: 9, m: 0 })
    expect(weekly("*/15 * * * *")).toBeNull()
    expect(weekly("0 9 1 * *")).toBeNull()
    expect(weeklyCron([1, 3], 8, 5)).toBe("5 8 * * 1,3")
    expect(weeklyCron([0, 1, 2, 3, 4, 5, 6], 8, 0)).toBe("0 8 * * *")
  })

  test("a dragged run takes the drop day or keeps its days", () => {
    expect(moveCron("0 9 * * 1", 3, 14 * 60 + 30)).toBe("30 14 * * 3")
    expect(moveCron("15 9 * * 0", 5, 9 * 60)).toBe("0 9 * * 5")
    expect(moveCron("0 9 * * 1-5", 3, 10 * 60)).toBe("0 10 * * 1-5")
    expect(moveCron("0 9 * * 1,3", 6, 8 * 60 + 15)).toBe("15 8 * * 1,3")
    expect(moveCron("0 9 * * *", 6, 9 * 60)).toBe("0 9 * * *")
    expect(moveCron("0 */2 * * *", 1, 600)).toBeNull()
    expect(moveCron("0 9 1 * *", 1, 600)).toBeNull()
    expect(moveCron("0 9 * * 1-5/2", 1, 600)).toBeNull()
  })

  test("a drop lands in the week and snaps to quarter hours", () => {
    expect(landing(2, 540, 1.4, 25)).toEqual([3, 570])
    expect(landing(0, 540, 0, 7.5)).toEqual([0, 555])
    expect(landing(6, 0, 3, 0)).toEqual([6, 0])
    expect(landing(0, 1380, 0, 45)).toEqual([0, 1425])
    expect(landing(0, 1380, 0, 400)).toEqual([0, 1439])
    expect(landing(0, 1439, 1, 0)).toEqual([1, 1439])
    expect(landing(1, 60, -4, -400)).toEqual([0, 0])
  })

  test("the week counts runs, told and needing the person", () => {
    const runs = [
      run({ outcome: "needs", deliveredAt: 5 }),
      run({ outcome: "needs", readAt: 6 }),
      run({ outcome: "nothing", state: "running" }),
      run({ outcome: "something" })
    ]
    expect(weekCounts(runs)).toEqual({ done: 3, told: 1, needs: 1 })
  })

  test("a telling says what became of it", () => {
    expect(toldOf(run({ deliveryNote: "refused" }))).toEqual({ kind: "refused" })
    expect(toldOf(run({ deliveryNote: "page is full" }))).toEqual({ kind: "note", note: "page is full" })
    expect(toldOf(run({ deliveryNote: "", held: true }))).toEqual({ kind: "held" })
    expect(toldOf(run({ deliveredAt: 9 }))).toEqual({ kind: "told" })
    expect(toldOf(run({}))).toEqual({ kind: "nothing" })
  })

  test("a once time is gone only after it passes", () => {
    const at = new Date(2026, 11, 24, 9, 0).getTime()
    expect(oncePassed("2026-12-24", "09:00", at - 1)).toBe(false)
    expect(oncePassed("2026-12-24", "09:00", at)).toBe(true)
    expect(oncePassed("not a date", "09:00", at + 1e9)).toBe(false)
    expect(oncePassed("2026-12-31", "23:59", new Date(2026, 11, 31, 15, 30).getTime())).toBe(false)
  })

  test("overlap groups share their widest lane count and reuse lanes when a block ends", () => {
    expect(lanes([[60, 120], [0, 60], [30, 90], [30, 50], [120, 180]])).toEqual([
      { lane: 0, laneCount: 3 },
      { lane: 0, laneCount: 3 },
      { lane: 1, laneCount: 3 },
      { lane: 2, laneCount: 3 },
      { lane: 0, laneCount: 1 }
    ])
    expect(lanes([])).toEqual([])
  })
})
