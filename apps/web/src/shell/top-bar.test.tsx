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
