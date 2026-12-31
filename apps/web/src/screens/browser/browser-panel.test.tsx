// The panel while the engine's browser starts: it says so, says why when it is slow, and stops on a tab or an error.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { BrowserPanel } from "./browser-panel"

const wire = vi.hoisted(() => ({ message: (_: Record<string, unknown>) => {}, sent: [] as Record<string, unknown>[] }))
vi.mock("./browser-connection", () => ({
  BrowserConnection: class {
    constructor(_chat: string | null, handlers: { onMessage: typeof wire.message }) {
      wire.message = handlers.onMessage
    }
    send(frame: Record<string, unknown>) {
      wire.sent.push(frame)
    }
    close() {}
  }
}))

beforeEach(() => void vi.useFakeTimers())
afterEach(() => (cleanup(), vi.useRealTimers()))

const go = () => {
  render(<BrowserPanel chatId="c1" agentName={() => "Zorel"} />)
  const address = screen.getByRole("textbox", { name: "Address" })
  fireEvent.change(address, { target: { value: "google.com" } })
  fireEvent.keyDown(address, { key: "Enter" })
}
const told = (message: Record<string, unknown>) => act(() => wire.message(message))

test("starting the browser is said at once, and why it is slow after a moment", () => {
  go()
  told({ t: "state", tabs: [], userControl: true })
  expect(screen.getByText("Opening the browser…")).toBeTruthy()
  expect(screen.queryByText(/may download a browser/)).toBeNull()
  act(() => void vi.advanceTimersByTime(4000))
  expect(screen.getByText(/may download a browser/)).toBeTruthy()
  told({ t: "state", tabs: [{ id: "t1", title: "Google", url: "https://google.com", active: true, owner: "you" }], userControl: true })
  expect(screen.queryByText("Opening the browser…")).toBeNull()
})

test("a browser that doesn't start leaves its error, not a spinner", () => {
  go()
  told({ t: "error", message: "No browser to run: install Google Chrome." })
  expect(screen.queryByText("Opening the browser…")).toBeNull()
  expect(screen.getByRole("alert").textContent).toContain("install Google Chrome")
})

test("a press that moves drags the page, one that doesn't is a click", () => {
  Element.prototype.setPointerCapture = () => {}
  render(<BrowserPanel chatId="c1" agentName={() => "Zorel"} />)
  told({ t: "state", tabs: [{ id: "t1", title: "Shop", url: "https://shop.com", active: true, owner: "you" }], userControl: true })
  const page = screen.getByRole("application")
  page.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect
  const at = (x: number) => ({ clientX: x, clientY: 50, isPrimary: true, button: 0 })
  wire.sent = []
  fireEvent.pointerDown(page, at(10))
  fireEvent.pointerMove(page, at(12)) // a hand that shakes
  fireEvent.pointerUp(page, at(12))
  fireEvent.click(page, at(12))
  expect(wire.sent).toEqual([{ t: "click", x: 0.12, y: 0.5, button: "left", clicks: 1 }])
  wire.sent = []
  fireEvent.pointerDown(page, at(10))
  fireEvent.pointerMove(page, at(60))
  fireEvent.pointerUp(page, at(80))
  fireEvent.click(page, at(80)) // the window's own, after a drag
  expect(wire.sent.filter((f) => f.do !== "move")).toEqual([{ t: "drag", do: "down", x: 0.1, y: 0.5 }, { t: "drag", do: "up", x: 0.8, y: 0.5 }])
  wire.sent = []
  fireEvent.contextMenu(page, at(30))
  expect(wire.sent).toEqual([{ t: "click", x: 0.3, y: 0.5, button: "right", clicks: 1 }])
})

test("the control is one button: take it, then hand it back; Take over on a reply's card takes it at once", () => {
  const tabs = [{ id: "t1", title: "Shop", url: "https://shop.com", active: true, owner: "a1" }]
  render(<BrowserPanel chatId="c1" agentName={() => "Ana"} focus={{ owner: "a1", full: false, take: true, seq: 1 }} />)
  wire.sent = []
  told({ t: "state", tabs, userControl: false })
  expect(wire.sent).toEqual([{ t: "take" }])
  fireEvent.click(screen.getByRole("button", { name: "Take control" }))
  expect(wire.sent).toEqual([{ t: "take" }, { t: "take" }])
  told({ t: "state", tabs, userControl: true })
  expect(screen.queryByRole("button", { name: "Take control" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Hand back control" }))
  expect(wire.sent.at(-1)).toEqual({ t: "release" })
})
