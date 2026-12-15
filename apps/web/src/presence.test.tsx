import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import { Presence } from "@zorel/ui"

afterEach(() => { cleanup(); vi.useRealTimers() })

test("a hidden panel plays its exit and unmounts after the theme's duration", () => {
  vi.useFakeTimers()
  const { rerender } = render(<Presence show><p>painel</p></Presence>)
  rerender(<Presence show={false}><p>painel</p></Presence>)
  expect(screen.getByText("painel").parentElement?.className).toContain("zr-leaving")
  act(() => { vi.advanceTimersByTime(200) })
  expect(screen.queryByText("painel")).toBeNull()
})
