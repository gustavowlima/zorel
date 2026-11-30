import { renderHook } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { usePollUntil } from "./poll"

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

test("it reloads while active, and stops once done", () => {
  const reload = vi.fn()
  const onStop = vi.fn()
  const { rerender } = renderHook(({ active, done }) => usePollUntil(active, reload, done, onStop), { initialProps: { active: false, done: false } })
  vi.advanceTimersByTime(5000)
  expect(reload).not.toHaveBeenCalled()
  rerender({ active: true, done: false })
  vi.advanceTimersByTime(4000)
  expect(reload).toHaveBeenCalledTimes(2)
  rerender({ active: true, done: true })
  expect(onStop).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(10_000)
  expect(reload).toHaveBeenCalledTimes(2)
})

test("it gives up after the last try", () => {
  const reload = vi.fn()
  const onStop = vi.fn()
  renderHook(() => usePollUntil(true, reload, false, onStop, 1000, 3))
  vi.advanceTimersByTime(10_000)
  expect(reload).toHaveBeenCalledTimes(3)
  expect(onStop).toHaveBeenCalledTimes(1)
})
