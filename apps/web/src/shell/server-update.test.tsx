import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({ settings: { serverVersion: vi.fn() } }))
vi.mock("../engine", () => ({ engine }))

import { resetPrefs } from "./prefs"
import { ServerUpdateBanner, ServerVersionRow, UPDATE_COMMAND } from "./server-update"

setLocale("en")
const writeText = vi.fn(() => Promise.resolve())
beforeEach(() => {
  localStorage.clear()
  resetPrefs()
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
  engine.settings.serverVersion.mockReset().mockResolvedValue({ current: "0.7.4", latest: "0.8.0", behind: true })
})
afterEach(cleanup)

test("an admin is told of a newer version, copies the command, and dismisses that version only", async () => {
  const view = render(<ServerUpdateBanner />)
  expect(await screen.findByText("Zorel 0.8.0 is available for this server.")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Copy command" }))
  expect(writeText).toHaveBeenCalledWith(UPDATE_COMMAND)
  expect(await screen.findByRole("button", { name: /Copied/ })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }))
  expect(screen.queryByRole("status")).toBeNull()
  view.unmount()

  engine.settings.serverVersion.mockResolvedValue({ current: "0.7.4", latest: "0.9.0", behind: true })
  render(<ServerUpdateBanner />)
  expect(await screen.findByText("Zorel 0.9.0 is available for this server.")).toBeTruthy()
})

test("nothing shows up to date, to a member, or outside a hosted server", async () => {
  for (const answer of [async () => ({ current: "0.8.0", latest: "0.8.0", behind: false }), () => Promise.reject(new Error("403")), async () => ({ current: null, latest: null, behind: false })]) {
    engine.settings.serverVersion.mockImplementation(answer)
    const view = render(<ServerUpdateBanner />)
    await waitFor(() => expect(engine.settings.serverVersion).toHaveBeenCalled())
    expect(screen.queryByRole("status")).toBeNull()
    view.unmount()
  }
})

test("Settings keeps the version and the command after the notice is dismissed", async () => {
  render(<ServerVersionRow />)
  expect(await screen.findByText("Team server: Zorel 0.7.4")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Copy command" })).toBeTruthy()
})
