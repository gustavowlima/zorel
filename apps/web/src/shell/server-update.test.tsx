import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({ settings: { serverVersion: vi.fn(), updateServer: vi.fn() } }))
vi.mock("../engine", () => ({ engine }))

import { resetPrefs } from "./prefs"
import { page, ServerUpdateBanner, ServerUpdateCard, ServerVersionRow, UPDATE_COMMAND, useServerUpdate } from "./server-update"

function Row() {
  const server = useServerUpdate()
  return server ? <ServerVersionRow server={server} /> : null
}

setLocale("en")
const writeText = vi.fn(() => Promise.resolve())
beforeEach(() => {
  localStorage.clear()
  resetPrefs()
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
  engine.settings.serverVersion.mockReset().mockResolvedValue({ current: "0.7.4", latest: "0.8.0", behind: true })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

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
  render(<Row />)
  expect(await screen.findByText("Team server: Zorel 0.7.4")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Copy command" })).toBeTruthy()
})

const here = (state: string, reason: string | null = null) => ({ current: "0.8.4", latest: "0.9.0", behind: true, update: { state, version: "0.9.0", reason, at: 1 } })

test("where the server can update itself, Update asks first, follows it, and opens the page again in the new version", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const reload = vi.spyOn(page, "reload").mockImplementation(() => {})
  engine.settings.serverVersion.mockResolvedValue(here("idle"))
  engine.settings.updateServer.mockResolvedValue(here("downloading"))
  render(<ServerUpdateBanner />)
  fireEvent.click(await screen.findByRole("button", { name: "Update" }))
  expect(await screen.findByText(/Agents pause and go on/)).toBeTruthy()
  expect(engine.settings.updateServer).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Update" }))
  engine.settings.serverVersion.mockResolvedValue(here("installing"))
  expect(await screen.findByText(/^Installing the new version/)).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull()

  engine.settings.serverVersion.mockRejectedValue(new Error("no server for a moment"))
  await vi.advanceTimersByTimeAsync(4000)
  expect(screen.getByText(/^Installing the new version/)).toBeTruthy()
  expect(reload).not.toHaveBeenCalled()
  engine.settings.serverVersion.mockResolvedValue({ ...here("done"), current: "0.9.0", behind: false })
  await vi.advanceTimersByTimeAsync(2000)
  await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
})

test("an update that was undone says so, shows why, and can be tried again", async () => {
  engine.settings.serverVersion.mockResolvedValue(here("undone", "no such table: chats"))
  render(<Row />)
  expect(await screen.findByText(/the previous version is back/)).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "See why" }))
  expect(await screen.findByText("no such table: chats")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  expect(await screen.findByText("Update to Zorel 0.9.0?")).toBeTruthy()
})

test("in the sidebar: what there is and its step, how it goes, and only an icon when folded", async () => {
  engine.settings.serverVersion.mockResolvedValue(here("idle"))
  const view = render(<ServerUpdateCard folded={false} />)
  expect((await screen.findByRole("status")).textContent).toContain("Zorel 0.9.0New version")
  expect(screen.getByRole("button", { name: "Update" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Dismiss" })).toBeTruthy()
  view.unmount()

  engine.settings.serverVersion.mockResolvedValue(here("downloading"))
  const going = render(<ServerUpdateCard folded={false} />)
  expect((await screen.findByRole("status")).textContent).toContain("Downloading 0.9.0")
  expect(screen.queryByRole("button")).toBeNull()
  going.unmount()

  engine.settings.serverVersion.mockResolvedValue(here("idle"))
  render(<ServerUpdateCard folded />)
  expect(await screen.findByRole("button", { name: "Zorel 0.9.0. New version. Update" })).toBeTruthy()
  expect(screen.queryByRole("status")).toBeNull()
})

test("while a call is recorded, Update offers to wait for it, and the wait can be called off", async () => {
  engine.settings.serverVersion.mockResolvedValue(here("idle"))
  render(<ServerUpdateCard folded={false} />)
  const update = await screen.findByRole("button", { name: "Update" })
  engine.settings.serverVersion.mockResolvedValue({ ...here("idle"), recording: { count: 1, titles: ["Weekly"] } }) // it started after the notice
  fireEvent.click(update)
  expect(await screen.findByText("A call is being recorded now: Weekly.")).toBeTruthy()
  const waiting = { ...here("idle"), recording: { count: 1, titles: ["Weekly"] }, waiting: true }
  engine.settings.updateServer.mockResolvedValue(waiting)
  engine.settings.serverVersion.mockResolvedValue(waiting) // and it is read again from here on
  expect(screen.getByRole("button", { name: "Update now" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Update when it ends" }))
  expect(engine.settings.updateServer).toHaveBeenLastCalledWith("after_calls")
  expect(await screen.findByText("After the call")).toBeTruthy()
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" })) // once the question is gone
  expect(engine.settings.updateServer).toHaveBeenLastCalledWith("cancel")
})
