import { expect, test } from "vitest"
import { COL_W, HEAD_W, ROW_H, indexAt, scrollTo, windowOf } from "./layout"
import { advance, everything, jump, navigate, rangeText, rectOf, single, type Pos } from "./selection"

const d = { rows: 100, cols: 26 }
const none = () => true

test("windowOf holds only what shows plus overscan, at any size", () => {
  expect(windowOf(0, 280, ROW_H, 100)).toEqual({ start: 0, end: 14 })
  expect(windowOf(ROW_H * 50, 280, ROW_H, 100)).toEqual({ start: 46, end: 64 })
  expect(windowOf(ROW_H * 19_990, 280, ROW_H, 20_000).end).toBe(20_000)
  const { start, end } = windowOf(0, 900, COL_W, 500)
  expect(end - start).toBeLessThan(15)
})

test("scrollTo moves the least, and indexAt clamps", () => {
  expect(scrollTo(10, ROW_H, 0, 280)).toBe(11 * ROW_H - 280)
  expect(scrollTo(2, ROW_H, 0, 280)).toBe(0)
  expect(scrollTo(0, ROW_H, 500, 280)).toBe(0)
  expect(indexAt(HEAD_W * 0 + 5, ROW_H, 10)).toBe(0)
  expect(indexAt(99_999, ROW_H, 10)).toBe(9)
})

test("arrow keys move and clamp, shift extends from the anchor", () => {
  const s = navigate(single({ r: 0, c: 0 }), "ArrowUp", { shift: false, ctrl: false }, d, 10, none)
  expect(s?.focus).toEqual({ r: 0, c: 0 })
  const down = navigate(single({ r: 2, c: 2 }), "ArrowDown", { shift: true, ctrl: false }, d, 10, none)!
  expect(rectOf(down)).toEqual({ r1: 2, c1: 2, r2: 3, c2: 2 })
  expect(navigate(single({ r: 2, c: 2 }), "x", { shift: false, ctrl: false }, d, 10, none)).toBeNull()
})

test("home, end, page keys", () => {
  const at = single({ r: 40, c: 5 })
  const key = (k: string, ctrl = false) => navigate(at, k, { shift: false, ctrl }, d, 10, none)!.focus
  expect(key("Home")).toEqual({ r: 40, c: 0 })
  expect(key("End")).toEqual({ r: 40, c: 25 })
  expect(key("Home", true)).toEqual({ r: 0, c: 0 })
  expect(key("End", true)).toEqual({ r: 99, c: 25 })
  expect(key("PageDown")).toEqual({ r: 50, c: 5 })
  expect(key("PageUp")).toEqual({ r: 30, c: 5 })
})

test("ctrl+arrow jumps over a run of filled cells and then to the next one", () => {
  const filled = new Set(["1:0", "2:0", "3:0", "6:0"])
  const empty = (p: Pos) => !filled.has(`${p.r}:${p.c}`)
  expect(jump({ r: 1, c: 0 }, [1, 0], d, empty)).toEqual({ r: 3, c: 0 })
  expect(jump({ r: 3, c: 0 }, [1, 0], d, empty)).toEqual({ r: 6, c: 0 })
  expect(jump({ r: 6, c: 0 }, [1, 0], d, empty)).toEqual({ r: 99, c: 0 })
  expect(jump({ r: 0, c: 0 }, [0, -1], d, empty)).toEqual({ r: 0, c: 0 })
})

test("tab and enter step to the side and down, shift reverses", () => {
  expect(advance(single({ r: 1, c: 1 }), "Tab", false, d).focus).toEqual({ r: 1, c: 2 })
  expect(advance(single({ r: 1, c: 1 }), "Enter", true, d).focus).toEqual({ r: 0, c: 1 })
  expect(advance(single({ r: 0, c: 0 }), "Tab", true, d).focus).toEqual({ r: 0, c: 0 })
})

test("range text", () => {
  expect(rangeText({ r1: 1, c1: 1, r2: 8, c2: 3 })).toBe("B2:D9")
  expect(rangeText({ r1: 0, c1: 27, r2: 0, c2: 27 })).toBe("AB1")
  expect(rectOf(everything(d))).toEqual({ r1: 0, c1: 0, r2: 99, c2: 25 })
})
