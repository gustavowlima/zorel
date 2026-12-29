import { describe, expect, test } from "vitest"
import { blockPosition, blocksOf, dropTarget, dropTargetAt } from "./week-view"
import { DAY_MS } from "../agenda/time"
import type { Routine, Week } from "./data"

describe("week view rules", () => {
  test("a drag lands where the pointer is released", () => {
    // A column 100px wide and an hour 44px tall: one column right and 30 minutes down, from 09:00 on Tuesday.
    const d = { routine: "r", key: "p0", day: 1, minutes: 540, from: [50, 50] as [number, number], at: [150, 72] as [number, number], moved: true }
    expect(dropTarget(d, 100)).toEqual([2, 570])
    // No width measured yet: the drag doesn't divide by zero, and the day stays inside the week.
    expect(dropTarget(d, 0)[0]).toBe(6)
  })

  test("a drag resolves its day against variable column widths", () => {
    const columns = [{ left: 100, width: 100 }, { left: 200, width: 260 }, { left: 460, width: 100 }]
    const drag = { routine: "r", key: "p0", day: 0, minutes: 540, from: [140, 50] as [number, number], at: [201, 72] as [number, number], moved: true }
    expect(dropTargetAt(drag, columns)).toEqual([1, 570])
  })

  test("runs and coming runs become blocks that split only the affected day's lanes", () => {
    const from = new Date(2026, 10, 30).getTime() // a Monday
    const routine = (id: string, cron: string | null) => ({ id, name: id, agentId: "a", cron } satisfies Partial<Routine>) as Routine
    const week = {
      runs: [{ id: "run1", routineId: "r1", outcome: "something", summary: "", createdAt: from + 9 * 3_600_000 }, { id: "run2", routineId: "gone", outcome: "nothing", summary: "", createdAt: from }],
      planned: [{ routineId: "r1", at: from + DAY_MS + 9 * 3_600_000 }, { routineId: "r2", at: from + 9 * 3_600_000 + 600_000 }]
    } as unknown as Week // runs are partial rows nested in the list
    const blocks = blocksOf(week, [routine("r1", "0 9 * * 1"), routine("r2", "0 */2 * * *")], from)
    expect(blocks.map((b) => [b.routine, b.day, b.look, b.movable, b.lane, b.laneCount])).toEqual([
      ["r1", 0, "something", false, 0, 2],
      ["r1", 1, "planned", true, 0, 1],
      ["r2", 0, "planned", false, 1, 2]
    ])
  })

  test("overlapping blocks each get their own width and keep their exact late-night start", () => {
    const first = blockPosition({ minutes: 23 * 60 + 45, lane: 0, laneCount: 2 })
    const second = blockPosition({ minutes: 23 * 60 + 59, lane: 1, laneCount: 2 })
    expect(first).toMatchObject({ top: 23.75 * 44, right: "calc(50% + var(--spacing) * 0.5)" })
    expect(second.top).toBeCloseTo(24 * 44 - 44 / 60)
    expect(second.left).toBe(first.right)
  })
})
