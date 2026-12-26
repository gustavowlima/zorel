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

test("what closes keeps its last content while it leaves, even when the caller has nothing left to draw", () => {
  vi.useFakeTimers()
  const { rerender } = render(<Presence show><p>tarefa</p></Presence>)
  rerender(<Presence show={false}>{null}</Presence>)
  expect(screen.getByText("tarefa")).toBeTruthy()
  act(() => { vi.advanceTimersByTime(200) })
  expect(screen.queryByText("tarefa")).toBeNull()
})

test("a kept panel is hidden after it leaves, and comes back with its state", () => {
  vi.useFakeTimers()
  const { rerender } = render(<Presence show keep><input aria-label="draft" /></Presence>)
  const field = screen.getByLabelText<HTMLInputElement>("draft")
  field.value = "half written"
  rerender(<Presence show={false} keep><input aria-label="draft" /></Presence>)
  act(() => void vi.advanceTimersByTime(1000))
  expect(field.closest("[hidden]")).toBeTruthy()
  rerender(<Presence show keep><input aria-label="draft" /></Presence>)
  expect(screen.getByLabelText<HTMLInputElement>("draft").value).toBe("half written")
  expect(field.closest("[hidden]")).toBeNull()
  vi.useRealTimers()
})
