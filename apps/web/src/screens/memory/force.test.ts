import { describe, expect, test } from "vitest"
import { type Body, carryBodies, labelsThatFit, REST_LENGTH, seedBody, step, WARM } from "./force"

const settle = (bodies: Body[], links: Array<[number, number]>) => {
  const shown = bodies.map(() => true)
  for (let frame = 0; frame < WARM; frame++) {
    step(bodies, links, shown)
    step(bodies, links, shown)
  }
}

describe("the map's forces", () => {
  test("the same map lands the same way", () => {
    const a = [0, 1, 2, 3].map(seedBody)
    const b = [0, 1, 2, 3].map(seedBody)
    const links: Array<[number, number]> = [[0, 1], [1, 2]]
    settle(a, links)
    settle(b, links)
    expect(a).toEqual(b)
  })

  test("a link pulls two points to about its rest length and the map comes to rest", () => {
    const bodies = [{ x: -300, y: 0, vx: 0, vy: 0 }, { x: 300, y: 0, vx: 0, vy: 0 }]
    settle(bodies, [[0, 1]])
    const distance = Math.hypot(bodies[1]!.x - bodies[0]!.x, bodies[1]!.y - bodies[0]!.y)
    expect(distance).toBeGreaterThan(REST_LENGTH * 0.5)
    expect(distance).toBeLessThan(REST_LENGTH * 2.5)
    expect(Math.hypot(bodies[0]!.vx, bodies[0]!.vy)).toBeLessThan(0.01)
  })

  test("points push apart when nothing links them", () => {
    const bodies = [{ x: 0, y: 0, vx: 0, vy: 0 }, { x: 1, y: 0, vx: 0, vy: 0 }]
    settle(bodies, [])
    expect(Math.hypot(bodies[1]!.x - bodies[0]!.x, bodies[1]!.y - bodies[0]!.y)).toBeGreaterThan(20)
  })

  test("a hidden point is not pushed, and a pulled one stays where the hand holds it", () => {
    const bodies = [{ x: 0, y: 0, vx: 0, vy: 0 }, { x: 2, y: 0, vx: 0, vy: 0 }, { x: 4, y: 0, vx: 0, vy: 0 }]
    step(bodies, [], [true, false, true], 0)
    // only the drift to the middle reaches it: no push from its neighbours (2 away, they would send it far)
    expect(Math.abs(bodies[1]!.x - 2)).toBeLessThan(0.02)
    expect(bodies[0]).toMatchObject({ x: 0, y: 0 })
  })

  test("a read again keeps the place of a point and spirals a new one", () => {
    const old = new Map([["a", { x: 7, y: 8, vx: 0, vy: 0 }]])
    const next = carryBodies(["a", "b"], old)
    expect(next[0]).toEqual({ x: 7, y: 8, vx: 0, vy: 0 })
    expect(next[1]).toEqual(seedBody(1))
  })
})

test("names that would cover each other: the one that matters most stays, the ones in focus always do", () => {
  const at = (x: number, rank: number, always = false) => ({ x, y: 0, text: "Billing", rank, always })
  expect([...labelsThatFit([at(0, 1), at(20, 5), at(200, 0)])].sort()).toEqual([1, 2])
  expect([...labelsThatFit([at(0, 1, true), at(20, 5), at(10, 0, true)])].sort()).toEqual([0, 2])
})
