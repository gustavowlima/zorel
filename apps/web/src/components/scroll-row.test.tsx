import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { ScrollRow } from "@zorel/ui"
import { afterEach, expect, test, vi } from "vitest"

afterEach(cleanup)
const labels = { back: "Back", forward: "Forward" }

/** jsdom has no layout: give the scroller the sizes of a row that is 600 wide in a 300 wide box. */
const sized = (el: HTMLElement, left: number) => {
  Object.defineProperty(el, "clientWidth", { configurable: true, value: 300 })
  Object.defineProperty(el, "scrollWidth", { configurable: true, value: 600 })
  el.scrollLeft = left
  fireEvent.scroll(el)
}
const scroller = () => document.querySelector<HTMLElement>(".zr-scrollrow-scroller")!

test("arrows show only for the direction that has more to scroll, and they scroll by a step", () => {
  render(<ScrollRow labels={labels}><button type="button">One</button></ScrollRow>)
  expect(screen.queryByRole("button", { name: "Back" })).toBeNull()
  const by = vi.fn()
  scroller().scrollBy = by as never
  sized(scroller(), 0)
  expect(screen.queryByRole("button", { name: "Back" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Forward" }))
  expect(by).toHaveBeenCalledWith({ left: 200, behavior: "smooth" })
  sized(scroller(), 150)
  fireEvent.click(screen.getByRole("button", { name: "Back" }))
  expect(by).toHaveBeenLastCalledWith({ left: -200, behavior: "smooth" })
  sized(scroller(), 300)
  expect(screen.queryByRole("button", { name: "Forward" })).toBeNull()
  expect(document.querySelector(".zr-scrollrow")!.hasAttribute("data-forward")).toBe(false)
  expect(document.querySelector(".zr-scrollrow")!.hasAttribute("data-back")).toBe(true)
})

test("a row that fits has no arrows and no fade", () => {
  render(<ScrollRow labels={labels}><button type="button">One</button></ScrollRow>)
  const el = scroller()
  Object.defineProperty(el, "clientWidth", { configurable: true, value: 300 })
  Object.defineProperty(el, "scrollWidth", { configurable: true, value: 300 })
  fireEvent.scroll(el)
  expect(screen.queryAllByRole("button", { name: /Back|Forward/ })).toHaveLength(0)
  expect(document.querySelector(".zr-scrollrow")!.hasAttribute("data-forward")).toBe(false)
})

test("a focused child scrolls into view", () => {
  render(<ScrollRow labels={labels}><button type="button">One</button></ScrollRow>)
  const into = vi.fn()
  const one = screen.getByRole("button", { name: "One" })
  one.scrollIntoView = into
  fireEvent.focus(one)
  expect(into).toHaveBeenCalled()
})
