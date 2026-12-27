// On the web a setting that only the desktop app has is not drawn (or is replaced by the typed fallback),
// and a section that cannot work is not in the menu (spec 036 D10).
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { setPlatform, type Platform } from "."
import { engine } from "../engine"
import { AboutGroup } from "../screens/settings/about"
import { OwnComputer } from "../screens/settings/computer"
import { find } from "../screens/settings/search"
import Settings, { sectionList } from "../screens/settings"
import { StartupGroup } from "../screens/settings/startup"

const call = vi.fn(async (command: string): Promise<unknown> => {
  if (command === "app_version") return "1.0.0"
  if (command === "is_team_server") return true
  throw new Error(`no ${command}`)
})
const desktop: Platform = { kind: "tauri", call: (async () => undefined) as never, openChannel: () => ({ id: new Promise(() => {}), mute() {} }), supports: () => true }
const web: Platform = { kind: "web", call: call as never, openChannel: () => ({ id: new Promise(() => {}), mute() {} }), supports: () => false }

beforeEach(() => {
  setPlatform(web)
})
afterEach(() => {
  cleanup()
  setPlatform(desktop)
  call.mockClear()
})

test("startup is not there, and never asks the shell", () => {
  const { container } = render(<StartupGroup />)
  expect(container.childElementCount).toBe(0)
  expect(call).not.toHaveBeenCalled()
})

test("Updates speaks only of the server, and is not there when its version isn't known", async () => {
  const version = vi.spyOn(engine.settings, "serverVersion").mockRejectedValueOnce(new Error("not for this person"))
  const { container } = render(<AboutGroup />)
  await waitFor(() => expect(version).toHaveBeenCalled())
  expect(container.childElementCount).toBe(0)
  cleanup()
  version.mockResolvedValue({ current: "0.8.8", latest: "0.8.8", behind: false })
  render(<AboutGroup />)
  expect(await screen.findByText(/0\.8\.8/)).toBeTruthy()
  expect(screen.queryByText(/^Version /)).toBeNull()
  expect(screen.queryByRole("button", { name: /Check now/ })).toBeNull()
  version.mockRestore()
})

test("the settings search doesn't offer what a browser doesn't have", () => {
  const sections = [{ id: "general", name: "General" }]
  const titles = () => find("check now", { sections, team: true }).concat(find("login", { sections, team: true })).map((f) => f.title)
  expect(titles()).toEqual([])
  setPlatform(desktop)
  expect(titles()).toContain("Check now")
})

test("without a system picker the folders to lend are typed", () => {
  render(<OwnComputer agentId={null} own lent={[]} onChange={() => {}} />)
  expect(screen.queryByRole("button", { name: /Lend folder/ })).toBeNull()
})

test("Settings drops the Places section and keeps the rest", async () => {
  render(<MemoryRouter initialEntries={["/settings"]}><Routes><Route path="/settings/*" element={<Settings />} /></Routes></MemoryRouter>)
  await waitFor(() => expect(screen.getByRole("link", { name: "Team" })).toBeTruthy())
  expect(screen.getByRole("link", { name: "Providers" })).toBeTruthy()
  expect(sectionList().map((s) => s.id)).not.toContain("places")
  setPlatform(desktop)
  expect(sectionList().map((s) => s.id)).toContain("places")
})
