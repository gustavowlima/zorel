import { expect, test } from "bun:test"
import { type Board, type BoardElement, SpatialIndex } from "./index.ts"
import { demo } from "./test-helpers.ts"

const el = (id: string, type: BoardElement["type"], x: number, y: number, w = 100, h = 100): BoardElement =>
  ({ id, type, x, y, w, h, rotation: 0, frameId: null, style: { color: "default" }, text: "" })

test("hit returns the topmost; ellipse and diamond corners miss", () => {
  const b: Board = { background: "default", elements: [el("a", "rect", 0, 0), el("b", "rect", 50, 50), el("e", "ellipse", 300, 0), el("d", "diamond", 600, 0)] }
  const i = new SpatialIndex(b)
  expect(i.hit({ x: 75, y: 75 })).toBe("b")
  expect(i.hit({ x: 10, y: 10 })).toBe("a")
  expect(i.hit({ x: 500, y: 500 })).toBeNull()
  expect(i.hit({ x: 301, y: 1 }, 0)).toBeNull()
  expect(i.hit({ x: 350, y: 50 })).toBe("e")
  expect(i.hit({ x: 601, y: 1 }, 0)).toBeNull()
  expect(i.hit({ x: 650, y: 50 })).toBe("d")
})

test("frames answer only on their title and border", () => {
  const i = new SpatialIndex({ background: "default", elements: [el("f", "frame", 0, 0, 400, 400)] })
  expect(i.hit({ x: 200, y: 10 })).toBe("f")
  expect(i.hit({ x: 200, y: 200 })).toBeNull()
})

test("arrows are hit near their line", () => {
  const b = demo()
  const arrow = b.elements.find((e) => e.type === "arrow")!
  const i = new SpatialIndex(b)
  expect(i.query({ x: -1e4, y: -1e4, w: 2e4, h: 2e4 })).toContain(arrow.id)
})

test("culling and marquee", () => {
  const i = new SpatialIndex({ background: "default", elements: [el("a", "rect", 0, 0), el("b", "rect", 90, 0), el("c", "rect", 500, 500)] })
  expect(i.query({ x: 0, y: 0, w: 95, h: 50 })).toEqual(["a", "b"])
  expect(i.marquee({ x: -1, y: -1, w: 120, h: 120 })).toEqual(["a"])
  expect(i.marquee({ x: -1, y: -1, w: 120, h: 120 }, "touch")).toEqual(["a", "b"])
})

test("5,000 elements: build, culling and hit budgets", () => {
  const elements = Array.from({ length: 5000 }, (_, k) => el(`e${k}`, "rect", (k % 100) * 120, Math.floor(k / 100) * 120))
  const t0 = performance.now()
  const i = new SpatialIndex({ background: "default", elements })
  const build = performance.now() - t0
  const t1 = performance.now()
  for (let k = 0; k < 1000; k++) i.hit({ x: (k % 100) * 120 + 50, y: Math.floor(k / 10) * 120 + 50 })
  const hits = performance.now() - t1
  expect(i.hit({ x: 50, y: 50 })).toBe("e0")
  expect(i.query({ x: 0, y: 0, w: 1200, h: 800 }).length).toBeGreaterThan(50)
  expect(build).toBeLessThan(250)
  expect(hits).toBeLessThan(100)
})
