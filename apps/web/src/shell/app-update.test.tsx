// A new version waits until the person restarts: the notice, the question while an agent works, and a failed install.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { type Platform, setPlatform } from "../platform"
import { AppUpdateBanner } from "./app-update"
import { Shell, status } from "./test-support"

const call = vi.fn()
const supports = vi.fn(() => true)
let ready: string | null
let before: Platform
beforeEach(() => {
  setLocale("en")
  ready = null
  supports.mockReturnValue(true)
  call.mockReset().mockImplementation(async (command: string) => (command === "update_ready" ? ready : undefined))
  before = setPlatform({ kind: "tauri", call, openChannel: vi.fn(), supports } as unknown as Platform)
})
afterEach(() => {
  cleanup()
  setPlatform(before)
})

const arrives = (version: string | null) => act(() => void window.dispatchEvent(new CustomEvent("zorel:update", { detail: version })))
const show = (running = false) =>
  render(<Shell data={{ statuses: new Map(running ? [["c1", status("c1", "running")]] : []) }}><AppUpdateBanner /></Shell>)
const installs = () => call.mock.calls.filter(([command]) => command === "update_install").length

test("it shows when a version arrives, not when a download fails, and Restart installs it", async () => {
  show()
  arrives(null)
  expect(screen.queryByRole("status")).toBeNull()
  arrives("0.8.3")
  expect(screen.getByText("Zorel 0.8.3 is ready.")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Restart now" }))
  expect(await screen.findByRole("button", { name: "Installing…" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Installing…" }))
  expect(installs()).toBe(1)
})

test("a page that opens later still finds it, and Later hides that version only", async () => {
  ready = "0.8.3"
  show()
  expect(await screen.findByText("Zorel 0.8.3 is ready.")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Later" }))
  expect(screen.queryByRole("status")).toBeNull()
  arrives("0.8.4")
  expect(screen.getByText("Zorel 0.8.4 is ready.")).toBeTruthy()
})

test("while an agent works it asks first, and Cancel installs nothing", () => {
  show(true)
  arrives("0.8.3")
  fireEvent.click(screen.getByRole("button", { name: "Restart now" }))
  expect(screen.getByRole("dialog", { name: "Restart Zorel?" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
  expect(installs()).toBe(0)
  fireEvent.click(screen.getByRole("button", { name: "Restart now" }))
  fireEvent.click(screen.getAllByRole("button", { name: "Restart now" }).at(-1) as HTMLElement)
  expect(installs()).toBe(1)
})

test("a failed install says so and can be tried again", async () => {
  call.mockImplementation(async (command: string) => { if (command === "update_install") throw new Error("read-only"); return null })
  show()
  arrives("0.8.3")
  fireEvent.click(screen.getByRole("button", { name: "Restart now" }))
  expect(await screen.findByText("Couldn't install Zorel 0.8.3. Try again.")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Restart now" }))
  await waitFor(() => expect(installs()).toBe(2))
})

test("the browser is never asked", () => {
  supports.mockReturnValue(false)
  show()
  expect(call).not.toHaveBeenCalled()
})
