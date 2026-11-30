import { cleanup, render } from "@testing-library/react"
import { afterEach, beforeEach, expect, test } from "vitest"
import { fakeViewport } from "./virtual-test-layout"
import { VirtualRows } from "./virtual-rows"

beforeEach(() => fakeViewport())
afterEach(cleanup)

const rows = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `r${i + from}` }))
const view = (items: Array<{ id: string }>, list = false) => (
  <VirtualRows items={items} getKey={(r) => r.id} estimate={40} list={list} render={(r) => <span>{r.id}</span>} />
)

test("500 rows mount only the ones in view", () => {
  const { container } = render(view(rows(500)))
  const mounted = container.querySelectorAll("[data-key]")
  expect(mounted.length).toBeGreaterThan(0)
  expect(mounted.length).toBeLessThan(40)
  expect(container.textContent).toContain("r0")
  expect(container.textContent).not.toContain("r499")
})

test("a list of rows is a ul of li", () => {
  const { container } = render(view(rows(500), true))
  expect(container.querySelector("ul > li[data-key]")).toBeTruthy()
})

test("rows are keyed: one that stays keeps its element when others join before it", () => {
  const { container, rerender } = render(view(rows(500)))
  const before = container.querySelector('[data-key="r3"]')
  expect(before).toBeTruthy()
  rerender(view([{ id: "new" }, ...rows(500)]))
  expect(container.querySelector('[data-key="r3"]')).toBe(before)
  expect(container.querySelector('[data-key="new"]')).toBeTruthy()
})

test("a short list renders every row plainly, with no wrapper of ours", () => {
  const { container } = render(view(rows(5)))
  expect(container.querySelectorAll("span")).toHaveLength(5)
  expect(container.querySelector("[data-key]")).toBeNull()
})
