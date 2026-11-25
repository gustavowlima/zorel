import { describe, expect, test } from "bun:test"
import { radius } from "./theme.ts"
import { EXAMPLES, firstUnseen, placeCard, spotlight, TIPS } from "./tips.ts"

describe("tips registry", () => {
  test("menu first, then the composer with the examples", () => {
    expect(TIPS.map((tip) => tip.id)).toEqual(["menu", "composer"])
    expect(TIPS[1]?.examples).toEqual(EXAMPLES)
    expect(TIPS[1]?.shape).toBe(radius.composer)
  })
  test("starts at the first unseen tip", () => {
    expect(firstUnseen(new Set())).toBe(0)
    expect(firstUnseen(new Set(["menu"]))).toBe(1)
    expect(firstUnseen(new Set(["composer"]))).toBe(0)
    expect(firstUnseen(new Set(["menu", "composer"]))).toBeUndefined()
  })
})

describe("spotlight", () => {
  const screen = { width: 390, height: 844 }
  test("grows the target by the pad and keeps its radius concentric", () => {
    expect(spotlight({ x: 16, y: 700, width: 358, height: 100 }, 20, 6, screen)).toEqual({ x: 10, y: 694, width: 370, height: 112, radius: 26 })
  })
  test("never leaves the screen", () => {
    const r = spotlight({ x: 2, y: 790, width: 388, height: 52 }, 20, 6, screen)
    expect(r.x).toBe(0)
    expect(r.x + r.width).toBe(390)
    expect(r.y + r.height).toBe(844)
  })
  test("a pill stays a pill, never an oval wider than its height", () => {
    expect(spotlight({ x: 300, y: 60, width: 80, height: 38 }, radius.round, 6, screen).radius).toBe(25)
  })
})

describe("placeCard", () => {
  const card = { width: 358, height: 200 }
  const band = { top: 50, bottom: 810 }
  test("below the target when it fits", () => {
    const p = placeCard({ x: 300, y: 60, width: 80, height: 40 }, card, 16, band, 18, 32)
    expect(p).toEqual({ side: "below", top: 118, arrowX: 324 })
  })
  test("above the target when below does not fit", () => {
    const p = placeCard({ x: 16, y: 680, width: 358, height: 110 }, card, 16, band, 18, 32)
    expect(p.side).toBe("above")
    expect(p.top).toBe(462)
    expect(p.top + card.height).toBeLessThanOrEqual(680)
    expect(p.arrowX).toBe(179)
  })
  test("clamped into the band when neither side fits", () => {
    const p = placeCard({ x: 16, y: 200, width: 358, height: 500 }, card, 16, band, 18, 32)
    expect(p.top).toBeGreaterThanOrEqual(band.top)
    expect(p.top + card.height).toBeLessThanOrEqual(band.bottom)
  })
  test("the pointer stays off the card's corners", () => {
    expect(placeCard({ x: 0, y: 60, width: 10, height: 10 }, card, 16, band, 18, 32).arrowX).toBe(32)
  })
})
