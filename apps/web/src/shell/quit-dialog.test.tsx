// ⌘Q asks before quitting: the page takes the shell's question, and only a confirm (or ⌘Q again) quits.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { type Platform, setPlatform } from "../platform"
import { QuitDialog } from "./quit-dialog"
import { Shell, status } from "./test-support"

const call = vi.fn()
let before: Platform
beforeEach(() => {
  setLocale("en")
  call.mockReset().mockResolvedValue(undefined)
  before = setPlatform({ kind: "tauri", call, openChannel: vi.fn(), supports: () => true } as unknown as Platform)
})
afterEach(() => {
  cleanup()
  setPlatform(before)
})

/** What quit.rs evaluates: true when the page took the question. */
const ask = (held: boolean) => {
  let taken = false
  act(() => {
    taken = !window.dispatchEvent(new CustomEvent("zorel:quit", { detail: { held }, cancelable: true }))
  })
  return taken
}
const show = (running = false) =>
  render(<Shell data={{ statuses: new Map(running ? [["c1", status("c1", "running")]] : []) }}><QuitDialog /></Shell>)

test("with nobody listening the shell is told so, and quits by itself", () => {
  expect(ask(true)).toBe(false)
})

test("it asks with Quit focused, and Quit quits", () => {
  show()
  expect(ask(false)).toBe(true)
  expect(screen.getByRole("dialog", { name: "Quit Zorel?" })).toBeTruthy()
  expect(call).not.toHaveBeenCalled()
  const quit = screen.getByRole("button", { name: "Quit" })
  expect(document.activeElement).toBe(quit)
  fireEvent.click(quit)
  expect(call.mock.calls.map(([command]) => command)).toEqual(["quit_now"])
})

test("Escape and Cancel keep the app open, and the next ⌘Q asks again", () => {
  show()
  ask(true)
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
  expect(screen.queryByRole("dialog")).toBeNull()
  ask(true)
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
  expect(screen.queryByRole("dialog")).toBeNull()
  ask(true)
  expect(screen.getByRole("dialog")).toBeTruthy()
  expect(call).not.toHaveBeenCalled()
})

test("progress shows only while ⌘Q is held, and ⌘Q again quits", () => {
  show()
  ask(true)
  expect(screen.getByRole("meter")).toBeTruthy()
  act(() => void window.dispatchEvent(new Event("zorel:quit-released")))
  expect(screen.queryByRole("meter")).toBeNull()
  expect(screen.getByText("Press ⌘Q again to quit.")).toBeTruthy()
  expect(ask(true)).toBe(true)
  expect(call.mock.calls.map(([command]) => command)).toEqual(["quit_now"])
})

test("when the shell can't read the key, a repeat of the same press doesn't quit before a second", () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(1000)
  show()
  ask(false)
  now.mockReturnValue(1300)
  ask(false)
  expect(call).not.toHaveBeenCalled()
  now.mockReturnValue(2000)
  ask(false)
  expect(call.mock.calls.map(([command]) => command)).toEqual(["quit_now"])
  now.mockRestore()
})

test("it says that agents stop only when one is working", () => {
  show(true)
  ask(false)
  expect(screen.getByText("Agents at work will stop.")).toBeTruthy()
  cleanup()
  show()
  ask(false)
  expect(screen.queryByText("Agents at work will stop.")).toBeNull()
})
