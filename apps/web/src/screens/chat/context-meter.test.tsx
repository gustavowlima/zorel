// The ring's number: the integer percent, nothing when the window is unknown, the warning tone from 80%.
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"

vi.mock("../../engine", () => ({ engine: { chats: { context: async () => undefined } } }))

import { ContextMeter, percentOf } from "./context-meter"
import type { ContextUsage } from "./types"

afterEach(cleanup)

const usage = (usedTokens: number, windowTokens: number | null): ContextUsage => ({ model: "m", usedTokens, windowTokens, parts: [], lastInputTokens: null, compactAfter: 40, messagesSinceSummary: 0 })
const meter = (u: ContextUsage | undefined) => render(<ContextMeter usage={u} reload={() => {}} onCompact={() => {}} onNewChat={() => {}} />)
const ring = (c: HTMLElement) => c.querySelector("[data-testid=context-ring]")!

test("the integer percent sits inside the ring, hidden from screen readers; the button label carries it", () => {
  const { container } = meter(usage(4_200, 10_000))
  expect(ring(container).textContent).toBe("42")
  expect(ring(container).getAttribute("aria-hidden")).toBe("true")
  expect(screen.getByRole("button").getAttribute("aria-label")).toContain("42%")
  expect(ring(container).getAttribute("data-warn")).toBe("false")
})

test("no number while the window or the usage is unknown", () => {
  expect(ring(meter(usage(5_000, null)).container).querySelector("b")).toBeNull()
  cleanup()
  expect(ring(meter(undefined).container).querySelector("b")).toBeNull()
})

test("the warning tone from 80%", () => {
  expect(ring(meter(usage(7_900, 10_000)).container).getAttribute("data-warn")).toBe("false")
  cleanup()
  const { container } = meter(usage(8_000, 10_000))
  expect(ring(container).getAttribute("data-warn")).toBe("true")
  expect(ring(container).textContent).toBe("80")
})

test("rounding: 1 below 1%, 99 until full, 100 only when full, 0 when empty", () => {
  expect(percentOf(usage(0, 10_000))).toBe(0)
  expect(percentOf(usage(3, 10_000))).toBe(1)
  expect(percentOf(usage(9_960, 10_000))).toBe(99)
  expect(percentOf(usage(10_000, 10_000))).toBe(100)
  expect(percentOf(usage(12_000, 10_000))).toBe(100)
  expect(percentOf(usage(1, null))).toBeUndefined()
})
