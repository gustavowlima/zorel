import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { FindBar, type FindBarProps } from "./find-bar"

beforeEach(() => setLocale("en"))
afterEach(cleanup)

const props = (over: Partial<FindBarProps> = {}): FindBarProps => ({ query: "cat", onQuery: vi.fn(), matchCase: false, onMatchCase: vi.fn(), total: 12, at: 2, onStep: vi.fn(), onClose: vi.fn(), replace: undefined, ...over })
const field = () => screen.getByLabelText("Find in this artifact")

test("the counter reads the current match and the total", () => {
  render(<FindBar {...props()} />)
  expect(screen.getByText("3 of 12")).toBeTruthy()
})

test("no results says so, and the step buttons are disabled", () => {
  render(<FindBar {...props({ total: 0, at: 0 })} />)
  expect(screen.getByText("No results")).toBeTruthy()
  expect((screen.getByLabelText("Next match") as HTMLButtonElement).disabled).toBe(true)
})

test("an empty query shows no counter", () => {
  render(<FindBar {...props({ query: "", total: 0 })} />)
  expect(screen.queryByText("No results")).toBeNull()
})

test("Enter steps forward, Shift+Enter back, Escape closes", () => {
  const p = props()
  render(<FindBar {...p} />)
  fireEvent.keyDown(field(), { key: "Enter" })
  fireEvent.keyDown(field(), { key: "Enter", shiftKey: true })
  fireEvent.keyDown(field(), { key: "Escape" })
  expect(p.onStep).toHaveBeenNthCalledWith(1, 1)
  expect(p.onStep).toHaveBeenNthCalledWith(2, -1)
  expect(p.onClose).toHaveBeenCalledOnce()
})

test("the field has the focus when the bar opens, and typing reports the query", () => {
  const p = props()
  render(<FindBar {...p} />)
  expect(document.activeElement).toBe(field())
  fireEvent.change(field(), { target: { value: "dog" } })
  expect(p.onQuery).toHaveBeenCalledWith("dog")
})

test("the arrows step and match case toggles", () => {
  const p = props()
  render(<FindBar {...p} />)
  fireEvent.click(screen.getByLabelText("Next match"))
  fireEvent.click(screen.getByLabelText("Previous match"))
  fireEvent.click(screen.getByLabelText("Match case"))
  expect(p.onStep).toHaveBeenCalledWith(1)
  expect(p.onStep).toHaveBeenCalledWith(-1)
  expect(p.onMatchCase).toHaveBeenCalledWith(true)
})

test("read-only: no replace toggle at all", () => {
  render(<FindBar {...props()} />)
  expect(screen.queryByLabelText("Show replace")).toBeNull()
})

test("editable: replace row opens and runs one or all with the typed text", () => {
  const replace = { onOne: vi.fn(), onAll: vi.fn() }
  render(<FindBar {...props({ replace })} />)
  expect(screen.queryByLabelText("Replace with")).toBeNull()
  fireEvent.click(screen.getByLabelText("Show replace"))
  fireEvent.change(screen.getByLabelText("Replace with"), { target: { value: "dog" } })
  fireEvent.click(screen.getByText("Replace"))
  fireEvent.click(screen.getByText("Replace all"))
  expect(replace.onOne).toHaveBeenCalledWith("dog")
  expect(replace.onAll).toHaveBeenCalledWith("dog")
})
