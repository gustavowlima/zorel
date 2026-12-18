// Timing budgets: wall-clock ceilings, not part of the default `bunx vitest run`. Run them on an idle machine with `bun run test:perf`.
import { type Board, type BoardElement, SpatialIndex } from "@zorel/board-core"
import { expect, test } from "vitest"
import { SNAP_PX, targetsNear } from "./snap-session"

const el = (id: string, x: number, y: number, w: number, h: number): BoardElement =>
  ({ id, type: "rect", x, y, w, h, rotation: 0, frameId: null, style: { color: "blue" }, text: "" }) as BoardElement

test("the target query on a 5k board stays well under a frame", () => {
  const board: Board = { background: "default", elements: Array.from({ length: 5000 }, (_, i) => el(`e${i}`, (i % 100) * 130, Math.floor(i / 100) * 110, 110, 80)) }
  const env = { board, index: new SpatialIndex(board), zoom: 1, view: { x: 0, y: 0, w: 1400, h: 900 } }
  const t = performance.now()
  for (let i = 0; i < 50; i++) targetsNear(env, { x: 1303 + i, y: 1003, w: 110, h: 80 }, new Set(), SNAP_PX)
  const per = (performance.now() - t) / 50
  console.info(`perf snap-session target query 5k: ${per.toFixed(3)} ms per query (ceiling 4)`)
  expect(per).toBeLessThan(4)
})
