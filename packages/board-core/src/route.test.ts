import { describe, expect, test } from "bun:test"
import { byId, type BoardElement, type Point, type Rect, type Side } from "./index.ts"
import { createRouteCache, curveBend, curveMid, elbowBend, facing, polylineOf, roundedPath, routeArrow, ROUTE } from "./route.ts"

const box = (id: string, r: Rect): BoardElement => ({ id, type: "rect", ...r, rotation: 0, frameId: null, style: { color: "default" }, text: "" })
const arrow = (from: NonNullable<BoardElement["from"]>, to: NonNullable<BoardElement["to"]>, extra: Partial<BoardElement> = {}): BoardElement =>
  ({ id: "a", type: "arrow", x: 0, y: 0, w: 0, h: 0, rotation: 0, frameId: null, style: { color: "default" }, text: "", from, to, route: "elbow", ...extra })

const SIDES: Exclude<Side, "auto">[] = ["top", "right", "bottom", "left"]
const NORMAL = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] } as const
const A: Rect = { x: 0, y: 0, w: 100, h: 60 }
// Relative positions of the second box: far right, diagonal, below, above-left, close (gap 30), same column, touching.
const OFFSETS: Record<string, Rect> = {
  right: { x: 300, y: 0, w: 120, h: 80 },
  diagonal: { x: 300, y: 200, w: 120, h: 80 },
  below: { x: 0, y: 200, w: 100, h: 60 },
  "above-left": { x: -300, y: -200, w: 90, h: 70 },
  close: { x: 130, y: 10, w: 100, h: 60 },
  column: { x: 20, y: -220, w: 60, h: 100 },
  touching: { x: 100, y: 0, w: 100, h: 60 }
}

const inside = (p: Point, b: Rect, shrink = 1): boolean => p.x > b.x + shrink && p.x < b.x + b.w - shrink && p.y > b.y + shrink && p.y < b.y + b.h - shrink
/** A segment crosses a box's interior when any of 50 samples falls inside (the segments are axis aligned). */
const crosses = (a: Point, b: Point, r: Rect): boolean => Array.from({ length: 51 }, (_, i) => i / 50).some((t) => inside({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, r))

const solve = (sa: Exclude<Side, "auto">, sb: Exclude<Side, "auto">, other: Rect, extra: Partial<BoardElement> = {}) => {
  const els = [box("s", A), box("t", other)]
  const arr = arrow({ shape: "s", side: sa }, { shape: "t", side: sb }, extra)
  return { r: routeArrow(arr, byId({ background: "default", elements: els }))!, arr }
}

describe("elbow routing table: every side pair at every relative position", () => {
  for (const [name, other] of Object.entries(OFFSETS)) {
    for (const sa of SIDES) {
      for (const sb of SIDES) {
        test(`${name}: ${sa} -> ${sb}`, () => {
          const { r } = solve(sa, sb, other)
          const pts = r.points
          // orthogonal
          for (let i = 1; i < pts.length; i++) expect(Math.abs(pts[i]!.x - pts[i - 1]!.x) < 1e-6 || Math.abs(pts[i]!.y - pts[i - 1]!.y) < 1e-6).toBe(true)
          if (name === "touching") return // ports can coincide: only orthogonality and determinism are promised
          // leaves and enters perpendicular to the sides
          const [nx, ny] = NORMAL[sa]
          expect((pts[1]!.x - pts[0]!.x) * nx + (pts[1]!.y - pts[0]!.y) * ny).toBeGreaterThan(0)
          const [mx, my] = NORMAL[sb]
          const n = pts.length
          expect((pts[n - 2]!.x - pts[n - 1]!.x) * mx + (pts[n - 2]!.y - pts[n - 1]!.y) * my).toBeGreaterThan(0)
          // no segment runs through either glued box
          for (let i = 1; i < n; i++) {
            expect(crosses(pts[i - 1]!, pts[i]!, A)).toBe(false)
            expect(crosses(pts[i - 1]!, pts[i]!, other)).toBe(false)
          }
          // deterministic
          expect(solve(sa, sb, other).r.points).toEqual(pts)
        })
      }
    }
  }
})

describe("shape of the route", () => {
  test("facing sides on one row is a straight line", () => {
    const { r } = solve("right", "left", { x: 300, y: 0, w: 100, h: 60 })
    expect(r.points).toEqual([{ x: 100, y: 30 }, { x: 300, y: 30 }])
  })
  test("facing sides offset vertically is a Z with the middle at `bend`", () => {
    const { r } = solve("right", "left", { x: 300, y: 200, w: 100, h: 60 })
    expect(r.points.map((p) => [p.x, p.y])).toEqual([[100, 30], [200, 30], [200, 230], [300, 230]])
    expect(solve("right", "left", { x: 300, y: 200, w: 100, h: 60 }, { bend: 0.25 }).r.points[1]!.x).toBe(160)
  })
  test("perpendicular sides make an L", () => {
    const { r } = solve("right", "top", { x: 300, y: 200, w: 100, h: 60 })
    expect(r.points.map((p) => [p.x, p.y])).toEqual([[100, 30], [350, 30], [350, 200]])
  })
  test("same side U goes around the outermost edge", () => {
    const { r } = solve("right", "right", { x: 300, y: 200, w: 100, h: 60 })
    expect(Math.max(...r.points.map((p) => p.x))).toBe(400 + ROUTE.stub)
  })
  test("straight and curved kinds", () => {
    const { r } = solve("right", "left", { x: 300, y: 200, w: 100, h: 60 }, { route: "straight" })
    expect(r.points).toHaveLength(2)
    expect(r.radius).toBe(0)
    const c = solve("right", "left", { x: 300, y: 200, w: 100, h: 60 }, { route: "curved" }).r
    expect(c.kind).toBe("curve")
    expect(c.ctrl).toHaveLength(2)
    expect(polylineOf(c)).toHaveLength(ROUTE.curveSteps + 1)
    expect(c.headDir.end.x).toBeCloseTo(1)
  })
  test("curved: bend 0.5 is the unbent curve, the sides of the chord bow opposite ways, the stored value is scale-free", () => {
    const other: Rect = { x: 300, y: 0, w: 100, h: 60 }
    const mid = (bend?: number) => curveMid(solve("right", "left", other, { route: "curved", ...(bend === undefined ? {} : { bend }) }).r)
    expect(mid(0.5)).toEqual(mid())
    expect(mid(0.25).y).toBeLessThan(30)
    expect(mid(0.75).y).toBeGreaterThan(30)
    expect(mid(0.75).y - 30).toBeCloseTo(30 - mid(0.25).y, 6)
  })
  test("curveBend inverts the bow: dragging the midpoint to a point gives the bend that routes through it", () => {
    const other: Rect = { x: 300, y: 100, w: 100, h: 60 }
    const els = [box("s", A), box("t", other)]
    const arr = arrow({ shape: "s", side: "right" }, { shape: "t", side: "left" }, { route: "curved" })
    const shapes = byId({ background: "default", elements: els })
    const to = { x: 190, y: 40 }
    const bend = curveBend(arr, shapes, to)!
    const mid = curveMid(routeArrow({ ...arr, bend }, shapes)!)
    // The bow is perpendicular to the chord, so the midpoint lands on the dragged point's perpendicular projection.
    const chord = { x: 200, y: 100 }, n = { x: -chord.y, y: chord.x }, k = Math.hypot(n.x, n.y)
    const d = ((to.x - mid.x) * n.x + (to.y - mid.y) * n.y) / k
    expect(d).toBeCloseTo(0, 6)
    expect(curveBend(arr, shapes, { x: 1e6, y: -1e6 })).toBeLessThanOrEqual(0.9)
    expect(curveBend({ ...arr, from: { x: 5, y: 5 }, to: { x: 5, y: 5 } }, shapes, to)).toBeNull()
  })
  test("heads point along the last and first segments", () => {
    const { r } = solve("right", "top", { x: 300, y: 200, w: 100, h: 60 })
    expect(r.headDir.end).toEqual({ x: 0, y: 1 })
    expect(r.headDir.start).toEqual({ x: -1, y: 0 })
  })
  test("label sits on the path at labelAt", () => {
    const { r } = solve("right", "left", { x: 300, y: 0, w: 100, h: 60 })
    expect(r.labelAt).toEqual({ x: 200, y: 30 })
    expect(solve("right", "left", { x: 300, y: 0, w: 100, h: 60 }, { labelAt: 0.25 }).r.labelAt).toEqual({ x: 150, y: 30 })
  })
  test("auto side picks the facing side", () => {
    const els = [box("s", A), box("t", { x: 300, y: 0, w: 100, h: 60 })]
    const r = routeArrow(arrow({ shape: "s", side: "auto" }, { shape: "t", side: "auto" }), byId({ background: "default", elements: els }))!
    expect(r.sides).toEqual({ from: "right", to: "left" })
  })
  test("a free end leaves along the dominant axis and needs no box", () => {
    const els = [box("s", A)]
    const r = routeArrow(arrow({ shape: "s", side: "right" }, { x: 400, y: 200 }), byId({ background: "default", elements: els }))!
    expect(r.points[0]).toEqual({ x: 100, y: 30 })
    expect(r.points.at(-1)).toEqual({ x: 400, y: 200 })
    expect(r.sides.to).toBeNull()
  })
  test("a missing shape gives no route", () => {
    expect(routeArrow(arrow({ shape: "gone", side: "auto" }, { x: 0, y: 0 }), new Map())).toBeNull()
  })
})

describe("rounded corners", () => {
  test("radius clamps to half the shorter neighbour", () => {
    const cmds = roundedPath([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 100 }], 12)
    expect(cmds).toEqual([["M", 0, 0], ["L", 5, 0], ["Q", 10, 0, 10, 5], ["L", 10, 100]])
  })
  test("full radius on long segments, sharp when a segment is empty", () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], 12)[1]).toEqual(["L", 88, 0])
    expect(roundedPath([{ x: 0, y: 0 }, { x: 5, y: 5 }], 12)).toEqual([["M", 0, 0], ["L", 5, 5]])
  })
})

describe("randomised layouts (property)", () => {
  // Small deterministic LCG: the same layouts every run.
  let seed = 7
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  test("1000 random disjoint pairs: orthogonal, valid and stable", () => {
    let done = 0
    while (done < 1000) {
      const a: Rect = { x: 0, y: 0, w: 40 + rand() * 160, h: 30 + rand() * 120 }
      const b: Rect = { x: -500 + rand() * 1000, y: -500 + rand() * 1000, w: 40 + rand() * 160, h: 30 + rand() * 120 }
      const gap = Math.hypot(Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w)), Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h)))
      if (gap < 12) continue
      done++
      const sa = SIDES[Math.floor(rand() * 4)]!, sb = SIDES[Math.floor(rand() * 4)]!
      const els = [box("s", a), box("t", b)]
      const arr = arrow({ shape: "s", side: sa }, { shape: "t", side: sb }, { bend: rand() })
      const shapes = byId({ background: "default", elements: els })
      const r = routeArrow(arr, shapes)!
      expect(routeArrow(arr, shapes)).toEqual(r)
      for (let i = 1; i < r.points.length; i++) {
        const [p, q] = [r.points[i - 1]!, r.points[i]!]
        expect(Math.abs(p.x - q.x) < 1e-6 || Math.abs(p.y - q.y) < 1e-6).toBe(true)
        if (crosses(p, q, a) || crosses(p, q, b)) throw new Error(JSON.stringify({ a, b, sa, sb, pts: r.points }))
      }
    }
  })
})

describe("performance and cache", () => {
  test("500 connectors route well under a frame budget", () => {
    const els = [box("s", A), box("t", { x: 400, y: 300, w: 100, h: 60 })]
    const shapes = byId({ background: "default", elements: els })
    const arr = arrow({ shape: "s", side: "auto" }, { shape: "t", side: "auto" })
    const t0 = performance.now()
    for (let i = 0; i < 500; i++) routeArrow(arr, shapes)
    expect(performance.now() - t0).toBeLessThan(40)
  })
  test("the cache returns the same route until an input changes", () => {
    const els = [box("s", A), box("t", { x: 400, y: 300, w: 100, h: 60 })]
    const arr = arrow({ shape: "s", side: "auto" }, { shape: "t", side: "auto" })
    const cache = createRouteCache()
    const first = cache.get(arr, byId({ background: "default", elements: els }))
    expect(cache.get(arr, byId({ background: "default", elements: els }))).toBe(first)
    const moved = [box("s", A), box("t", { x: 400, y: 400, w: 100, h: 60 })]
    expect(cache.get(arr, byId({ background: "default", elements: moved }))).not.toBe(first)
  })
})

describe("elbowBend (the path handle)", () => {
  const shapes = byId({ background: "default", elements: [box("s", A), box("t", { x: 300, y: 200, w: 100, h: 60 })] })
  const arr = arrow({ shape: "s", side: "right" }, { shape: "t", side: "left" })
  test("inverts the bend of a Z: dragging the middle segment to x gives the bend that routes through x", () => {
    const b = elbowBend(arr, shapes, { x: 160, y: 0 })!
    expect(routeArrow({ ...arr, bend: b }, shapes)!.points[1]!.x).toBeCloseTo(160, 6)
  })
  test("is clamped to 0.1..0.9 and null when the stubs coincide", () => {
    expect(elbowBend(arr, shapes, { x: -500, y: 0 })).toBe(0.1)
    expect(elbowBend(arr, shapes, { x: 9000, y: 0 })).toBe(0.9)
    const flat = byId({ background: "default", elements: [box("s", A), box("t", { x: 140, y: 0, w: 100, h: 60 })] })
    expect(elbowBend(arrow({ shape: "s", side: "right" }, { shape: "t", side: "left" }), flat, { x: 120, y: 0 })).toBeNull()
  })
  test("facing: the side whose normal points at the target", () => {
    expect(facing(A, { x: 500, y: 30 })).toBe("right")
    expect(facing(A, { x: 50, y: -90 })).toBe("top")
  })
})
