import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Chart, ProgressMeter } from "@zorel/ui"
import { afterEach, beforeEach, expect, test } from "vitest"

afterEach(cleanup)

// jsdom has no layout: the plot reports a fixed size through the observer the chart reads.
beforeEach(() => {
  globalThis.ResizeObserver = class {
    constructor(private callback: ResizeObserverCallback) {}
    observe() {
      this.callback([{ contentRect: { width: 400, height: 200 } } as ResizeObserverEntry], this as never)
    }
    unobserve() {}
    disconnect() {}
  }
  Element.prototype.getBoundingClientRect = () => ({ width: 400, height: 200, left: 0, top: 0, right: 400, bottom: 200, x: 0, y: 0, toJSON() {} })
})

const days = ["Mon", "Tue", "Wed", "Thu", "Fri"]
const one = [{ name: "Claude", color: "var(--color-series-1)", values: [1, 2, 3, 4, 5] }]
const chart = (props: Partial<React.ComponentProps<typeof Chart>> = {}) => <Chart label="Cost per day" labels={days} series={one} top={6} show={(v) => v.toFixed(0)} {...props} />
const slider = () => screen.getByRole("slider", { name: "Cost per day" })

test("the chart is a slider that reads the last day at rest", () => {
  render(chart())
  expect(slider().getAttribute("aria-valuetext")).toBe("Fri: Claude 5")
  expect(slider().getAttribute("aria-valuenow")).toBe("4")
  expect(slider().getAttribute("aria-valuemax")).toBe("4")
})

test("the arrow keys move the readout and Home and End jump to the ends", () => {
  render(chart())
  const node = slider()
  fireEvent.focus(node)
  const press = (key: string) => {
    fireEvent.keyDown(node, { key })
    return node.getAttribute("aria-valuetext")
  }
  expect(node.getAttribute("aria-valuetext")).toBe("Fri: Claude 5")
  expect(press("ArrowLeft")).toBe("Thu: Claude 4")
  expect(press("ArrowLeft")).toBe("Wed: Claude 3")
  expect(press("Home")).toBe("Mon: Claude 1")
  expect(press("ArrowLeft")).toBe("Mon: Claude 1")
  expect(press("ArrowRight")).toBe("Tue: Claude 2")
  expect(press("End")).toBe("Fri: Claude 5")
  expect(press("ArrowRight")).toBe("Fri: Claude 5")
})

test("the pointer reads the nearest day and shows the tooltip with the sum of several lines", () => {
  const two = [...one, { name: "Codex", color: "var(--color-series-2)", values: [1, 1, 1, 1, 1] }]
  const { container } = render(chart({ series: two, total: "Total" }))
  expect(container.querySelector(".zr-chart-tip")).toBeNull()
  fireEvent.pointerMove(slider(), { clientX: 0 })
  expect(slider().getAttribute("aria-valuetext")).toBe("Mon: Claude 1, Codex 1")
  const tip = container.querySelector(".zr-chart-tip")!
  expect(tip.textContent).toContain("Total")
  expect(tip.textContent).toContain("2")
  fireEvent.pointerLeave(slider())
  expect(slider().getAttribute("aria-valuetext")).toBe("Fri: Claude 5, Codex 1")
})

test("a tip replaces the value in the readout, and a chart with no value axis draws none", () => {
  const { container } = render(chart({ series: [{ ...one[0]!, tips: ["a", "b", "c", "d", "e"] }], show: () => "" }))
  expect(slider().getAttribute("aria-valuetext")).toBe("Fri: Claude e")
  expect(container.querySelector(".zr-chart-yaxis")).toBeNull()
})

test("the axis names the first, the marked and the last column, with a legend for several lines", () => {
  const { container } = render(chart({ mark: 4, series: [...one, { name: "Codex", color: "var(--color-series-2)", values: [0, 0, 0, 0, 0] }] }))
  const names = [...container.querySelectorAll(".zr-chart-tick")].map((n) => n.textContent)
  expect(names[0]).toBe("Mon")
  expect(names[names.length - 1]).toBe("Fri")
  expect(container.querySelector(".zr-chart-tick-strong")?.textContent).toBe("Fri")
  expect(container.querySelectorAll(".zr-chart-legend li").length).toBe(2)
})

test("a limit's meter reports its percent and warns from 60%, danger from 80%", () => {
  const { rerender } = render(<ProgressMeter kind="limit" used={0.2} />)
  const meter = () => screen.getByRole("meter")
  expect(meter().getAttribute("aria-valuenow")).toBe("20")
  expect(meter().getAttribute("data-tone")).toBe("success")
  rerender(<ProgressMeter kind="limit" used={0.65} />)
  expect(meter().getAttribute("data-tone")).toBe("warning")
  rerender(<ProgressMeter kind="limit" used={0.3} pace={1.4} />)
  expect(meter().getAttribute("data-tone")).toBe("warning")
  expect(meter().querySelectorAll(".zr-pmeter-fill").length).toBe(2)
  rerender(<ProgressMeter kind="limit" used={0.85} />)
  expect(meter().getAttribute("data-tone")).toBe("danger")
})

test("a share is the accent and a stacked bar keeps only the parts that have a share", () => {
  const { container, rerender } = render(<ProgressMeter kind="share" share={0.4} />)
  expect(screen.getByRole("meter").getAttribute("aria-valuenow")).toBe("40")
  rerender(<ProgressMeter kind="stacked" label="Models" parts={[{ share: 0.7, color: "red" }, { share: 0, color: "blue" }, { share: 0.3, color: "green" }]} />)
  expect(screen.getByRole("img", { name: "Models" })).toBeTruthy()
  expect(container.querySelectorAll(".zr-pmeter-part").length).toBe(2)
})
