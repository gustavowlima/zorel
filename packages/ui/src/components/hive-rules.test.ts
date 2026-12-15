// The backdrop's lighting is pure geometry: it tests without a canvas.
import { expect, test } from "bun:test"
import { dab, FADE_MS, pitch, RAMP, shade, sweep, wave } from "./hive-rules.ts"

test("a touch lights cells by distance on one ramp, the edge roughened per cell, a ring lights where it passes", () => {
  const steps = [0, 1, 2, 3, 4].map((d) => dab(d, 0.5))
  expect(steps).toEqual([...steps].sort((a, b) => b - a))
  expect(dab(0, 1)).toBe(1)
  expect(dab(1, 0.9)).toBeGreaterThan(dab(1, 0.1))
  expect(shade(1).step).toBe(RAMP.length - 1)
  expect(shade(0.05).step).toBe(0)
  expect(wave(100, 100, 14, 1)).toBeGreaterThan(wave(100, 130, 14, 1))
  expect(wave(100, 400, 14, 1)).toBeLessThan(0)
  expect(sweep(0, 800, 900).x).toBeLessThan(sweep(1, 800, 900).x)
  expect(FADE_MS).toBeGreaterThan(0)
  expect(pitch(400)).toBe(11)
  expect(pitch(9999)).toBe(18)
})
