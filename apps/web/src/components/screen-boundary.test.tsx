import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ScreenBoundary } from "./screen-boundary"

let broken = true
function Screen() {
  if (broken) throw new Error("boom")
  return <p>fine</p>
}

afterEach(cleanup)

describe("ScreenBoundary", () => {
  it("shows the failed state, then the screen again after Try again", () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    render(<ScreenBoundary><Screen /></ScreenBoundary>)
    expect(screen.getByRole("alert")).toBeTruthy()
    broken = false
    fireEvent.click(screen.getByRole("button"))
    expect(screen.getByText("fine")).toBeTruthy()
  })

  it("lets go of the failure when the route changes", () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    broken = true
    const { rerender } = render(<ScreenBoundary resetKey="/a"><Screen /></ScreenBoundary>)
    expect(screen.getByRole("alert")).toBeTruthy()
    broken = false
    rerender(<ScreenBoundary resetKey="/b"><Screen /></ScreenBoundary>)
    expect(screen.getByText("fine")).toBeTruthy()
  })
})
