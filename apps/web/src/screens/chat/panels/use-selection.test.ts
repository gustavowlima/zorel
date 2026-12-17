import { describe, expect, it } from "vitest"
import { NO_SELECTION, selectionReducer as r } from "./use-selection"

const rows = ["a", "b", "c", "d"].map((path) => ({ path }))

describe("selectionReducer", () => {
  it("a plain click picks one row and moves cursor and anchor", () => {
    expect(r(NO_SELECTION, { type: "click", path: "b", rows, toggle: false, extend: false })).toEqual({ selected: ["b"], cursor: "b", anchor: "b" })
  })
  it("Ctrl/⌘ toggles a row in and out", () => {
    const one = r(NO_SELECTION, { type: "click", path: "a", rows, toggle: false, extend: false })
    const two = r(one, { type: "click", path: "c", rows, toggle: true, extend: false })
    expect(two.selected).toEqual(["a", "c"])
    expect(r(two, { type: "click", path: "a", rows, toggle: true, extend: false }).selected).toEqual(["c"])
  })
  it("Shift+click selects the range from the anchor, keeping it", () => {
    const one = r(NO_SELECTION, { type: "click", path: "b", rows, toggle: false, extend: false })
    expect(r(one, { type: "click", path: "d", rows, toggle: false, extend: true })).toEqual({ selected: ["b", "c", "d"], cursor: "d", anchor: "b" })
  })
  it("arrows start at the top, clamp at the ends and extend with Shift", () => {
    const first = r(NO_SELECTION, { type: "step", delta: 1, extend: false, rows })
    expect(first).toEqual({ selected: ["a"], cursor: "a", anchor: "a" })
    const end = r(first, { type: "step", delta: rows.length, extend: true, rows })
    expect(end).toEqual({ selected: ["a", "b", "c", "d"], cursor: "d", anchor: "a" })
    expect(r(end, { type: "step", delta: -rows.length, extend: false, rows }).cursor).toBe("a")
    expect(r(NO_SELECTION, { type: "step", delta: 1, extend: false, rows: [] })).toBe(NO_SELECTION)
  })
  it("clear keeps the cursor and anchor; reset drops the anchor", () => {
    const s = { selected: ["a"], cursor: "a", anchor: "a" }
    expect(r(s, { type: "clear" })).toEqual({ selected: [], cursor: "a", anchor: "a" })
    expect(r(s, { type: "reset" })).toEqual({ selected: [], cursor: "a", anchor: null })
  })
})
