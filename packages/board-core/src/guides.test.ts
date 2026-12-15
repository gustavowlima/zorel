import { expect, test } from "bun:test"
import { type Guide, snapMove, snapResize } from "./guides.ts"
import type { Rect } from "./types.ts"

const r = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h })
const T = 6

test("no candidates, or nothing within the threshold: no snap and no guides", () => {
  expect(snapMove(r(0, 0, 50, 50), [], T)).toEqual({ dx: 0, dy: 0, guides: [] })
  expect(snapMove(r(0, 0, 50, 50), [r(300, 300, 50, 50)], T)).toEqual({ dx: 0, dy: 0, guides: [] })
})

test("left edges align: snaps x only and draws a vertical edge line spanning both boxes", () => {
  const s = snapMove(r(103, 200, 50, 50), [r(100, 0, 80, 60)], T)
  expect(s.dx).toBe(-3)
  expect(s.dy).toBe(0)
  expect(s.guides).toEqual([{ axis: "x", at: 100, from: 0, to: 250, kind: "edge" }])
})

test("centre to centre within the threshold", () => {
  const s = snapMove(r(34, 200, 40, 40), [r(0, 0, 100, 60)], T) // moving centre 54, candidate centre 50
  expect(s.dx).toBe(-4)
  expect(s.guides[0]).toMatchObject({ axis: "x", at: 50, kind: "center" })
})

test("both axes at once", () => {
  const s = snapMove(r(102, 61, 40, 40), [r(100, 0, 80, 60)], T) // x: left edges; y: top 61 -> bottom 60
  expect([s.dx, s.dy]).toEqual([-2, -1])
  expect(new Set(s.guides.map((g) => g.axis))).toEqual(new Set(["x", "y"]))
})

test("several candidates: the nearest anchor wins; ties go to the earlier candidate", () => {
  expect(snapMove(r(104, 300, 0, 40), [r(100, 0, 0, 30), r(106, 100, 0, 30)], T).dx).toBe(2)
  expect(snapMove(r(103, 300, 0, 40), [r(100, 0, 0, 30), r(106, 100, 0, 30)], T).dx).toBe(-3)
  expect(snapMove(r(103, 300, 0, 40), [r(106, 100, 0, 30), r(100, 0, 0, 30)], T).dx).toBe(3)
})

test("every candidate on the snapped line extends the same guide", () => {
  const s = snapMove(r(101, 300, 40, 40), [r(100, 0, 30, 30), r(100, 100, 30, 30)], T)
  expect(s.guides).toEqual([{ axis: "x", at: 100, from: 0, to: 340, kind: "edge" }])
})

test("threshold edges: exactly the threshold snaps, a hair more does not", () => {
  expect(snapMove(r(106, 300, 0, 40), [r(100, 0, 0, 30)], T).dx).toBe(-6)
  expect(snapMove(r(106.01, 300, 0, 40), [r(100, 0, 0, 30)], T).dx).toBe(0)
})

test("it is deterministic", () => {
  const c = [r(100, 0, 30, 30), r(106, 100, 30, 30), r(50, 50, 20, 20)]
  expect(snapMove(r(103, 300, 40, 40), c, T)).toEqual(snapMove(r(103, 300, 40, 40), c, T))
})

test("equal spacing between two neighbours: centres in the gap and marks both gaps", () => {
  // A [0,50] and B [250,300]; the box is 50 wide: the middle position starts at 125.
  const s = snapMove(r(128, 20, 50, 50), [r(0, 0, 50, 90), r(250, 0, 50, 90)], T)
  expect(s.dx).toBe(-3)
  const gaps = s.guides.filter((g: Guide) => g.kind === "gap")
  expect(gaps.map((g) => [g.axis, g.from, g.to])).toEqual([["y", 50, 125], ["y", 175, 250]])
})

test("equal spacing continues a row of two: the box repeats their gap", () => {
  // A [0,50], B [80,130] (gap 30): the next slot starts at 160.
  const s = snapMove(r(163, 10, 50, 50), [r(0, 0, 50, 70), r(80, 0, 50, 70)], T)
  expect(s.dx).toBe(-3)
  expect(s.guides.filter((g) => g.kind === "gap").length).toBe(2)
})

test("equal spacing on the vertical axis gives vertical gap segments", () => {
  const s = snapMove(r(10, 163, 50, 50), [r(0, 0, 70, 50), r(0, 80, 70, 50)], T)
  expect(s.dy).toBe(-3)
  expect(s.guides.filter((g) => g.kind === "gap").every((g) => g.axis === "x")).toBe(true)
})

test("an edge snap wins over a spacing snap on the same axis", () => {
  const s = snapMove(r(128, 20, 50, 50), [r(0, 0, 50, 90), r(250, 0, 50, 90), r(131, 200, 10, 10)], T)
  expect(s.dx).toBe(3)
})

test("resize snaps only the dragged edges, per handle", () => {
  const c = [r(200, 0, 50, 50)]
  // se drags right + bottom: right edge at 203 snaps to 200 (left edge of the candidate)
  expect(snapResize(r(100, 100, 103, 40), "se", c, T)).toMatchObject({ dx: -3, dy: 0 })
  // the same box dragged by nw moves left/top, so the right edge never snaps
  expect(snapResize(r(100, 100, 103, 40), "nw", c, T).dx).toBe(0)
  // e handle: x only, y untouched even when the bottom is close to the candidate bottom
  expect(snapResize(r(100, 10, 103, 38), "e", c, T)).toMatchObject({ dx: -3, dy: 0 })
  // n handle: top edge 48 snaps to the candidate's bottom 50
  const n = snapResize(r(100, 48, 100, 100), "n", c, T)
  expect(n).toMatchObject({ dx: 0, dy: 2 })
  expect(n.guides[0]).toMatchObject({ axis: "y", at: 50 })
})

test("resize: an unknown handle or no candidates does nothing", () => {
  expect(snapResize(r(0, 0, 10, 10), "zz", [r(0, 0, 10, 10)], T).guides).toEqual([])
  expect(snapResize(r(0, 0, 10, 10), "se", [], T).guides).toEqual([])
})

test("5k pre-filtered candidates stay far under a frame", () => {
  const c = Array.from({ length: 5000 }, (_, i) => r((i % 100) * 70, Math.floor(i / 100) * 70, 50, 50))
  const t = performance.now()
  for (let i = 0; i < 20; i++) snapMove(r(1003 + i, 1003, 50, 50), c, T)
  expect((performance.now() - t) / 20).toBeLessThan(8)
})
