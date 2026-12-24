// The top bar's slot: a screen's <TopBar> lands in the frame's slot, in place without a frame, and nothing shows without one.
import { cleanup, render, screen } from "@testing-library/react"
import { useState } from "react"
import { afterEach, expect, test } from "vitest"
import { TopBar, TopBarSlot } from "./top-bar"

afterEach(cleanup)

function Host({ show }: { show: boolean }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  return (
    <>
      <div data-testid="slot" ref={setSlot} />
      <main data-testid="screen">
        <TopBarSlot.Provider value={slot}>
          {show && (
            <TopBar title="Memory">
              <button type="button">Act</button>
            </TopBar>
          )}
        </TopBarSlot.Provider>
      </main>
    </>
  )
}

test("a screen's TopBar renders its title and actions into the frame's slot", () => {
  render(<Host show />)
  const slot = screen.getByTestId("slot")
  expect(slot.querySelector("h1")?.textContent).toBe("Memory")
  expect(slot.querySelector("button")?.textContent).toBe("Act")
  expect(screen.getByTestId("screen").textContent).toBe("")
})

test("a screen without a TopBar leaves the slot empty", () => {
  render(<Host show={false} />)
  expect(screen.getByTestId("slot").childElementCount).toBe(0)
})

test("outside a frame the TopBar renders in place", () => {
  render(<TopBar title="Alone" />)
  expect(screen.getByRole("heading", { name: "Alone" })).toBeTruthy()
})

// Tauri's drag script reads the nearest marked ancestor: a bare mark counts only for clicks on that very element, and the
// screen's bar covers the strip whole. "deep" takes the title and the empty space too (drag, and double-click to zoom).
test("the title and the empty space of the bar belong to the window's drag region", async () => {
  const frame = (await import("./frame.tsx?raw")).default as string
  expect(frame.match(/data-tauri-drag-region(="\w+")?/g)).toEqual(['data-tauri-drag-region="deep"'])
})
