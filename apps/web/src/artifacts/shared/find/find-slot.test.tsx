import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, test } from "vitest"
import { FindPlace, FindSlotContext } from "./find-slot"

afterEach(cleanup)

test("the find bar is drawn in the header's slot when the shell offers one, and floats in place when it does not", () => {
  const slot = document.createElement("div")
  document.body.append(slot)
  const { unmount } = render(<FindSlotContext.Provider value={slot}><FindPlace><span>bar</span></FindPlace></FindSlotContext.Provider>)
  expect(slot.textContent).toBe("bar")
  unmount()
  render(<FindPlace><span>bar</span></FindPlace>)
  expect(screen.getByText("bar").parentElement?.className).toContain("find-slot")
})
