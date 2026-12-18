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

test("a windowed list keeps its list semantics: a list of listitems", () => {
  const { container } = render(view(rows(500), true))
  expect(container.querySelector('[role="list"] [role="listitem"][data-key]')).toBeTruthy()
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

test("a windowed row follows the state its render function reads (same item, new render)", () => {
  const items = rows(500)
  const draw = (mark: string) => <VirtualRows items={items} getKey={(r) => r.id} estimate={40} render={(r) => <span>{r.id}{mark}</span>} />
  const { container, rerender } = render(draw(""))
  expect(container.querySelector('[data-key="r1"]')?.textContent).toBe("r1")
  rerender(draw(" (editing)"))
  expect(container.querySelector('[data-key="r1"]')?.textContent).toBe("r1 (editing)")
})

test("a windowed list tells a screen reader its size and each row's place", () => {
  const { container } = render(view(rows(500), true))
  const row = container.querySelector('[role="listitem"][data-key="r2"]')
  expect(row?.getAttribute("aria-setsize")).toBe("500")
  expect(row?.getAttribute("aria-posinset")).toBe("3")
})
