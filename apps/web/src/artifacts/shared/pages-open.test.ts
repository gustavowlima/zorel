import { beforeEach, describe, expect, test } from "vitest"
import { renderHook, act } from "@testing-library/react"
import { togglePagesOpen, usePagesOpen } from "./pages-open"

describe("pages sidebar state", () => {
  beforeEach(() => localStorage.clear())
  test("closed by default; the toggle opens it for every reader and is remembered", () => {
    const a = renderHook(() => usePagesOpen())
    const b = renderHook(() => usePagesOpen())
    expect(a.result.current).toBe(false)
    act(() => togglePagesOpen())
    expect([a.result.current, b.result.current]).toEqual([true, true])
    expect(localStorage.getItem("zorel.document.pages.open")).toBe("1")
    act(() => togglePagesOpen())
    expect(a.result.current).toBe(false)
  })
})
