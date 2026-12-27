import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { type Platform, setPlatform } from "../../platform"
import { startWebApp } from "../../platform/web-app"
import { WebAppInvite } from "./web-app-invite"

const on = new Set<string>()
const web: Platform = { kind: "web", call: vi.fn() as never, openChannel: vi.fn() as never, supports: () => false }
const TITLE = "Use Zorel as an app"
const agent = (value: string) => vi.spyOn(navigator, "userAgent", "get").mockReturnValue(value)

startWebApp()
beforeEach(() => {
  localStorage.clear()
  on.clear()
  on.add("(pointer: coarse)")
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: on.has(query), addEventListener() {}, removeEventListener() {} }))
  setPlatform(web)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test("an iPhone gets the steps; put away, it doesn't come back; a computer gets nothing", () => {
  agent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) Safari/604.1")
  render(<WebAppInvite />)
  expect(screen.getByText(/Add to Home Screen/)).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Install" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Not now" }))
  expect(screen.queryByText(TITLE)).toBeNull()
  cleanup()
  render(<WebAppInvite />)
  expect(screen.queryByText(TITLE)).toBeNull()
  cleanup()
  localStorage.clear()
  on.clear()
  render(<WebAppInvite />)
  expect(screen.queryByText(TITLE)).toBeNull()
})

test("Android's own offer becomes the Install button, once", () => {
  agent("Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile")
  render(<WebAppInvite />)
  expect(screen.queryByText(TITLE)).toBeNull()
  const prompt = vi.fn(async () => {})
  act(() => void window.dispatchEvent(Object.assign(new Event("beforeinstallprompt"), { prompt })))
  fireEvent.click(screen.getByRole("button", { name: "Install" }))
  expect(prompt).toHaveBeenCalledOnce()
  expect(screen.queryByText(TITLE)).toBeNull()
})

test("open from its icon, it offers the notices instead", () => {
  on.add("(display-mode: standalone)")
  vi.stubGlobal("Notification", { permission: "default" })
  render(<WebAppInvite />)
  expect(screen.queryByText(TITLE)).toBeNull()
  expect(screen.getByText("Know when you are needed")).toBeTruthy()
})
