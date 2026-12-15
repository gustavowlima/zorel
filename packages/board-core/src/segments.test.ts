import { describe, expect, test } from "bun:test"
import { parseBoard, serialize } from "./json.ts"
import { byId, routeArrow } from "./index.ts"
import { moveSegment, segmentHandles, throughVia, tidy, viaOf, viaPoints } from "./segments.ts"
import type { BoardElement, Point } from "./types.ts"

const P = (x: number, y: number): Point => ({ x, y })
// A Z: right out of (0,30), down at x 20, into (300,230) from the left.
const Z = [P(0, 30), P(20, 30), P(20, 230), P(300, 230)]

describe("tidy", () => {
  test.each([
    ["zero-length segment", [P(0, 0), P(0, 0), P(10, 0)], [P(0, 0), P(10, 0)]],
    ["collinear middle point", [P(0, 0), P(5, 0), P(10, 0)], [P(0, 0), P(10, 0)]],
    ["a spike that doubles back", [P(0, 0), P(10, 0), P(4, 0)], [P(0, 0), P(4, 0)]],
    ["a real corner stays", [P(0, 0), P(10, 0), P(10, 10)], [P(0, 0), P(10, 0), P(10, 10)]]
  ])("%s", (_n, input, want) => expect(tidy(input)).toEqual(want))
})

describe("segmentHandles", () => {
  test("one per segment, in the middle, axis across the segment", () => {
    expect(segmentHandles(Z)).toEqual([
      { index: 0, at: P(10, 30), axis: "y" }, { index: 1, at: P(20, 130), axis: "x" }, { index: 2, at: P(160, 230), axis: "y" }
    ])
  })
  test("short segments are skipped", () => expect(segmentHandles(Z, 30).map((h) => h.index)).toEqual([1, 2]))
  test("a diagonal has none", () => expect(segmentHandles([P(0, 0), P(10, 10)])).toEqual([]))
})

describe("moveSegment", () => {
  test("a middle segment moves across; the neighbours stretch and stay orthogonal", () => {
    expect(moveSegment(Z, 1, 40)).toEqual([P(0, 30), P(60, 30), P(60, 230), P(300, 230)])
  })
  test("a horizontal middle segment moves up and down", () => {
    const U = [P(0, 0), P(0, -50), P(200, -50), P(200, 0)]
    expect(moveSegment(U, 1, -30)).toEqual([P(0, 0), P(0, -80), P(200, -80), P(200, 0)])
  })
  test("the end segments keep their anchors and get a jog near them", () => {
    expect(moveSegment(Z, 0, 25)).toEqual([P(0, 30), P(10, 30), P(10, 55), P(20, 55), P(20, 230), P(300, 230)])
    const out = moveSegment(Z, 2, 10)
    expect(out[0]).toEqual(P(0, 30))
    expect(out.at(-1)).toEqual(P(300, 230))
  })
  test("a straight line gets a jog at both ends (and is orthogonal)", () => {
    expect(moveSegment([P(0, 0), P(200, 0)], 0, 30)).toEqual([P(0, 0), P(20, 0), P(20, 30), P(180, 30), P(180, 0), P(200, 0)])
  })
  test("landing on a neighbour's line merges the segments", () => {
    expect(moveSegment(Z, 1, -20)).toEqual([P(0, 30), P(0, 230), P(300, 230)])
  })
  test("zero delta and a bad index change nothing", () => {
    expect(moveSegment(Z, 1, 0)).toEqual(Z)
    expect(moveSegment(Z, 9, 5)).toEqual(Z)
  })
  test("deterministic: same input, same output", () => expect(moveSegment(Z, 1, 33.3)).toEqual(moveSegment(Z, 1, 33.3)))
})

describe("via", () => {
  test("viaOf keeps the interior vertices, rounded; viaPoints reads them back", () => {
    expect(viaOf([P(0, 0), P(10.004, 0), P(10.004, 7), P(20, 7)])).toEqual([10, 0, 10, 7])
    expect(viaPoints([10, 0, 10, 7])).toEqual([P(10, 0), P(10, 7)])
    expect(viaOf([P(0, 0), P(5, 0)])).toEqual([])
  })
  test("the stored corners reproduce the path", () => expect(throughVia(Z[0]!, viaPoints(viaOf(Z)), Z.at(-1)!)).toEqual(Z))
  test("a moved end gets one corner so the path stays orthogonal, leaving along its side", () => {
    expect(throughVia(P(0, 60), viaPoints([20, 30, 20, 230]), P(300, 230), "x", "x")).toEqual([P(0, 60), P(20, 60), P(20, 230), P(300, 230)])
  })
})

const arrow = (extra: Partial<BoardElement> = {}): BoardElement =>
  ({ id: "a", type: "arrow", x: 0, y: 0, w: 0, h: 0, rotation: 0, frameId: null, style: { color: "default" }, text: "", from: { shape: "s", side: "right" }, to: { shape: "t", side: "left" }, route: "elbow", ...extra }) as BoardElement
const rect = (id: string, x: number, y: number): BoardElement => ({ id, type: "rect", x, y, w: 100, h: 60, rotation: 0, frameId: null, style: { color: "blue" }, text: "" })
const shapes = byId({ background: "default", elements: [rect("s", 0, 0), rect("t", 300, 200)] })

describe("routeArrow with a manual route", () => {
  test("follows `via`, flags manual, keeps the anchors", () => {
    const r = routeArrow(arrow({ via: [120, 30, 120, 230] }), shapes)!
    expect(r.manual).toBe(true)
    expect(r.points).toEqual([P(100, 30), P(120, 30), P(120, 230), P(300, 230)])
  })
  test("absent via is the automatic route; a straight connector ignores it", () => {
    expect(routeArrow(arrow(), shapes)!.manual).toBeUndefined()
    expect(routeArrow(arrow({ route: "straight", via: [120, 30, 120, 230] }), shapes)!.points).toHaveLength(2)
  })
  test("a label with no labelAt sits on the middle of the longest segment; labelAt wins", () => {
    expect(routeArrow(arrow({ via: [120, 30, 120, 230] }), shapes)!.labelAt).toEqual(P(120, 130))
    expect(routeArrow(arrow({ via: [120, 30, 120, 230], labelAt: 0.1 }), shapes)!.labelAt).not.toEqual(P(120, 130))
  })
})

describe("storage", () => {
  const board = { background: "default", elements: [rect("s", 0, 0), rect("t", 300, 200), arrow({ via: [120, 30, 120, 230] })] }
  test("via round-trips through json, and a v1 file without it re-saves to the same bytes", () => {
    const text = serialize(board)
    expect(parseBoard(text).board.elements[2]!.via).toEqual([120, 30, 120, 230])
    expect(serialize(parseBoard(text).board)).toBe(text)
    const plain = serialize({ ...board, elements: [arrow()] })
    expect(plain).not.toContain("via")
    expect(serialize(parseBoard(plain).board)).toBe(plain)
  })
  test("invalid values are dropped on read", () => {
    for (const bad of [[1], [1, 2, 3], ["a", "b"], "x", [], Array(40).fill(1)]) {
      const raw = JSON.parse(serialize(board))
      raw.elements[2].via = bad
      expect(parseBoard(raw).board.elements[2]!.via).toBeUndefined()
    }
  })
})
