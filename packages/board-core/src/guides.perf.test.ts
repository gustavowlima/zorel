// Timing budgets: wall-clock ceilings, not part of the default `bun run test`. Run them on an idle machine with `bun run test:perf`.
import { expect, test } from "bun:test"
import { snapMove } from "./guides.ts"
import type { Rect } from "./types.ts"

const r = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h })

test("5k pre-filtered candidates stay far under a frame", () => {
  const c = Array.from({ length: 5000 }, (_, i) => r((i % 100) * 70, Math.floor(i / 100) * 70, 50, 50))
  const t = performance.now()
  for (let i = 0; i < 20; i++) snapMove(r(1003 + i, 1003, 50, 50), c, 6)
  const per = (performance.now() - t) / 20
  console.info(`perf guides 5k candidates: ${per.toFixed(3)} ms per snap (ceiling 8)`)
  expect(per).toBeLessThan(8)
})
