// The panel while the engine's browser starts: it says so, says why when it is slow, and stops on a tab or an error.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { BrowserPanel } from "./browser-panel"

const wire = vi.hoisted(() => ({ message: (_: Record<string, unknown>) => {} }))
vi.mock("./browser-connection", () => ({
  BrowserConnection: class {
    constructor(_chat: string | null, handlers: { onMessage: typeof wire.message }) {
      wire.message = handlers.onMessage
    }
    send() {}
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
