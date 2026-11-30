// On the web a control that needs the desktop app is disabled with its reason (or replaced by the typed fallback),
// and a section that cannot work is not in the menu (spec 036 D10).
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { setPlatform, type Platform } from "."
import { AboutGroup } from "../screens/settings/about"
import { OwnComputer } from "../screens/settings/computer"
import Settings, { sectionList } from "../screens/settings"
import { StartupRows } from "../screens/settings/startup"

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

const disabled = (name: string | RegExp) => (screen.getByRole(name instanceof RegExp ? "button" : "switch", { name }) as HTMLInputElement | HTMLButtonElement).disabled

test("startup rows are off with their reason and never ask the shell", async () => {
  render(<StartupRows />)
  expect(screen.getAllByText("Only in the desktop app.")).toHaveLength(2)
  expect(screen.getAllByRole("switch").every((s) => (s as HTMLInputElement).disabled)).toBe(true)
  expect(call).not.toHaveBeenCalled()
})

test("the update check is disabled with its reason", async () => {
  render(<AboutGroup />)
  await screen.findByText("Version 1.0.0")
  expect(screen.getByText("Only in the desktop app.")).toBeTruthy()
  expect(disabled(/Check now/)).toBe(true)
})

test("without a system picker the folders to lend are typed", () => {
  render(<OwnComputer agentId={null} own="container" lent={[]} onChange={() => {}} />)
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
