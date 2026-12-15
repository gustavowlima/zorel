// Timing budgets: wall-clock ceilings, not part of the default `bun run test`. Run them on an idle machine with `bun run test:perf`.
import { expect, test } from "bun:test"
import { type BoardElement, SpatialIndex } from "./index.ts"

const el = (id: string, x: number, y: number): BoardElement => ({ id, type: "rect", x, y, w: 100, h: 100, rotation: 0, frameId: null, style: { color: "default" }, text: "" })

test("5,000 elements: build and hit budgets", () => {
  const elements = Array.from({ length: 5000 }, (_, k) => el(`e${k}`, (k % 100) * 120, Math.floor(k / 100) * 120))
  const t0 = performance.now()
  const i = new SpatialIndex({ background: "default", elements })
  const build = performance.now() - t0
  const t1 = performance.now()
  for (let k = 0; k < 1000; k++) i.hit({ x: (k % 100) * 120 + 50, y: Math.floor(k / 10) * 120 + 50 })
  const hits = performance.now() - t1
  console.info(`perf spatial-index 5k: build ${build.toFixed(2)} ms (ceiling 250), 1000 hits ${hits.toFixed(2)} ms (ceiling 100)`)
  expect(build).toBeLessThan(250)
  expect(hits).toBeLessThan(100)
})
