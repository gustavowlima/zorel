// Timing budgets: wall-clock ceilings, not part of the default `bun run test`. Run them on an idle machine with `bun run test:perf`.
import { expect, test } from "bun:test"
import { byId, type BoardElement } from "./index.ts"
import { routeArrow } from "./route.ts"

const box = (id: string, r: { x: number; y: number; w: number; h: number }): BoardElement => ({ id, type: "rect", ...r, rotation: 0, frameId: null, style: { color: "default" }, text: "" })

test("500 connectors route well under a frame budget", () => {
  const els = [box("s", { x: 0, y: 0, w: 100, h: 60 }), box("t", { x: 400, y: 300, w: 100, h: 60 })]
  const shapes = byId({ background: "default", elements: els })
  const arr: BoardElement = { id: "a", type: "arrow", x: 0, y: 0, w: 0, h: 0, rotation: 0, frameId: null, style: { color: "default" }, text: "", from: { shape: "s", side: "auto" }, to: { shape: "t", side: "auto" }, route: "elbow" }
  const t0 = performance.now()
  for (let i = 0; i < 500; i++) routeArrow(arr, shapes)
  const ms = performance.now() - t0
  console.info(`perf route 500 connectors: ${ms.toFixed(2)} ms (ceiling 40)`)
  expect(ms).toBeLessThan(40)
})
