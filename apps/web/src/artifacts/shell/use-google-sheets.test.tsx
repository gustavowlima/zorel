import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const e = vi.hoisted(() => ({ toGoogleSheets: vi.fn(), google: vi.fn(), googleClient: vi.fn(), googleConnect: vi.fn() }))
vi.mock("../../engine", () => ({ engine: { artifacts: { toGoogleSheets: e.toGoogleSheets }, agenda: e } }))
vi.mock("../../platform", () => ({ platform: { kind: "web", call: vi.fn() } }))

import { platform } from "../../platform"
import { poll } from "../../screens/agenda/google"
import { useGoogleSheets } from "./use-google-sheets"

const URL_MADE = "https://docs.google.com/spreadsheets/d/1/edit"
const refused = (reason: string) => Object.assign(new Error("no"), { body: { reason } })
function Screen() {
  const sheets = useGoogleSheets("s1")
  return <><button type="button" onClick={sheets.send}>go</button>{sheets.overlays}</>
}
const tab = { opener: {}, closed: false, close: vi.fn(), location: { replace: vi.fn() } }

beforeEach(() => {
  setLocale("en")
  poll.ms = 1
  vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window)
  vi.spyOn(console, "error").mockImplementation(() => {})
  e.googleClient.mockResolvedValue({ configured: true })
  e.googleConnect.mockResolvedValue({ authorizeUrl: "https://accounts.google.com/x" })
  e.google.mockResolvedValueOnce({ connected: true, connectionId: "old" }).mockResolvedValue({ connected: true, connectionId: "new" })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

test("the copy opens in the tab of the click", async () => {
  e.toGoogleSheets.mockResolvedValue({ url: URL_MADE })
  render(<Screen />)
  fireEvent.click(screen.getByText("go"))
  expect(await screen.findByText("Copy created in Google Sheets.")).toBeTruthy()
  expect(tab.location.replace).toHaveBeenCalledWith(URL_MADE)
  expect(e.googleConnect).not.toHaveBeenCalled()
})

test("the first time it asks Google for Drive in that same tab, then makes the copy; Open leads to it", async () => {
  e.toGoogleSheets.mockRejectedValueOnce(refused("connect")).mockResolvedValue({ url: URL_MADE })
  render(<Screen />)
  fireEvent.click(screen.getByText("go"))
  expect(await screen.findByText("Copy created in Google Sheets.")).toBeTruthy()
  expect(e.googleConnect).toHaveBeenCalledWith("drive")
  expect(tab.location.replace.mock.calls).toEqual([["https://accounts.google.com/x"]]) // from then on the tab is Google's
  expect(window.open).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole("button", { name: "Open" }))
  expect(platform.call).toHaveBeenCalledWith("open_external", { url: URL_MADE })
})

test("a permission left unticked is said once, not asked again in a loop", async () => {
  e.toGoogleSheets.mockRejectedValue(refused("connect"))
  render(<Screen />)
  fireEvent.click(screen.getByText("go"))
  expect((await screen.findByRole("alert")).textContent).toContain("tick the Google Drive permission")
  expect(e.googleConnect).toHaveBeenCalledTimes(1)
})
