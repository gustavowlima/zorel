import { describe, expect, test } from "vitest"
import { identityRows, moveOnScreen, rowMapOf } from "./row-map"
import { advance, navigate, single } from "./selection"

describe("row map", () => {
  test("identity maps every row to itself", () => {
    const m = identityRows(5)
    expect([m.count, m.changed, m.at(3), m.of(3), m.of(9)]).toEqual([5, false, 3, 3, -1])
    expect(m.runs(1, 3)).toEqual([[1, 3]])
  })
  const m = rowMapOf([0, 4, 2, 7], 10) // rows 0, 4, 2, 7 show, in that order
  test("positions both ways, hidden rows are -1, nearest is the first shown row at or after the index", () => {
    expect([m.count, m.at(1), m.of(2), m.of(3), m.nearest(3), m.nearest(8)]).toEqual([4, 4, 2, -1, 1, 3])
  })
  test("runs are by real index and skip hidden rows", () => {
    expect(m.runs(0, 9)).toEqual([[0, 0], [2, 2], [4, 4], [7, 7]])
    expect(rowMapOf([0, 1, 2, 5, 6], 10).runs(0, 9)).toEqual([[0, 2], [5, 6]])
  })
  test("boxes group rows that are next to each other on screen", () => {
    expect(m.boxes({ r1: 0, c1: 1, r2: 5, c2: 2 })).toEqual([{ r1: 0, c1: 1, r2: 2, c2: 2 }]) // real 0, 2, 4 sit at 0, 2, 1
    const sorted = rowMapOf([0, 5, 1, 6, 2], 10) // a sort that scatters rows 0..2 over the screen
    expect(sorted.boxes({ r1: 0, c1: 0, r2: 2, c2: 0 })).toEqual([{ r1: 0, c1: 0, r2: 0, c2: 0 }, { r1: 2, c1: 0, r2: 2, c2: 0 }, { r1: 4, c1: 0, r2: 4, c2: 0 }])
    expect(m.boxes({ r1: 3, c1: 0, r2: 3, c2: 0 })).toEqual([])
  })
  test("moving down goes to the next shown row, and a hidden focus snaps to the next shown one", () => {
    const down = (focus: number) => moveOnScreen(m, single({ r: focus, c: 0 }), identityRows(4), (s, d) => navigate(s, "ArrowDown", { shift: false, ctrl: false }, d, 5, () => false)!)
    expect(down(0).focus.r).toBe(4)
    expect(down(4).focus.r).toBe(2)
    expect(down(3).focus.r).toBe(2) // row 3 is hidden: it counts as the shown row after it (4), so down goes to the one after that
    expect(moveOnScreen(m, single({ r: 7, c: 0 }), identityRows(4), (s, d) => advance(s, "Enter", false, d)).focus.r).toBe(7)
  })
})
