import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({
  changes: vi.fn((_told: (item: { list: string }) => void) => () => {}),
  workspaces: { paused: vi.fn(), setPaused: vi.fn() },
  usage: { accounts: vi.fn(), readLimits: vi.fn() }
}))
vi.mock("../engine", () => ({ engine }))

import { SidebarFoot, rowsOf, toneOf, usePaused } from "./sidebar-foot"

setLocale("en")
afterEach(cleanup)
const NOW = 1_000_000_000_000
const account = (id: string, windows: Array<{ id: string; usedPercent: number; resetsAt: number | null }>, over = {}) =>
  ({ id, label: id, kind: "subscription", provider: "claude-cli", isDefault: true, installed: true, loggedIn: true, identity: null, loggingIn: false, limitedUntil: null, usage: { readAt: NOW, windows }, createdAt: 1, ...over }) as never

beforeEach(() => {
  engine.workspaces.paused.mockReset().mockResolvedValue(false)
  engine.workspaces.setPaused.mockReset().mockResolvedValue(undefined)
  engine.usage.accounts.mockReset().mockResolvedValue([])
  engine.usage.readLimits.mockReset().mockResolvedValue({})
})

function Foot({ folded = false }: { folded?: boolean }) {
  const pause = usePaused()
  return <SidebarFoot folded={folded} place={null} paused={pause.paused} pending={0} onInbox={() => {}} onTogglePause={pause.toggle} onUsage={() => {}} onSettings={() => {}} />
}

test("the account closest to its limit comes first, signed-out ones are left out", () => {
  const rows = rowsOf([account("calm", [{ id: "five_hour", usedPercent: 10, resetsAt: null }]), account("busy", [{ id: "five_hour", usedPercent: 97, resetsAt: NOW + 1000 }]), account("out", [], { loggedIn: false })], NOW)
  expect(rows.map((r) => r.account.id)).toEqual(["busy", "calm"])
  expect(toneOf(rows[0]!.windows[0]!)).toBe("critical")
})

test("the usage popover lists the accounts' windows, or says none is connected", async () => {
  render(<Foot />)
  fireEvent.click(screen.getByRole("button", { name: "Usage" }))
  expect(await screen.findByText("No AI connected yet.")).toBeTruthy()
  cleanup()
  engine.usage.accounts.mockResolvedValue([account("work", [{ id: "five_hour", usedPercent: 42, resetsAt: null }])])
  render(<Foot />)
  fireEvent.click(screen.getByRole("button", { name: "Usage" }))
  expect(await screen.findByText("42%")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Read limits now" }))
  await waitFor(() => expect(engine.usage.readLimits).toHaveBeenCalledWith("work", true))
})

test("Pause all agents asks the engine and turns into Resume; a refusal puts it back", async () => {
  render(<Foot folded />)
  fireEvent.click(screen.getByRole("button", { name: "Pause all agents" }))
  await waitFor(() => expect(engine.workspaces.setPaused).toHaveBeenCalledWith(true))
  expect(screen.getByRole("button", { name: "Resume" })).toBeTruthy()
  engine.workspaces.setPaused.mockRejectedValueOnce(new Error("x"))
  vi.spyOn(console, "error").mockImplementation(() => {})
  fireEvent.click(screen.getByRole("button", { name: "Resume" }))
  await waitFor(() => expect(screen.getByRole("button", { name: "Resume" })).toBeTruthy())
})

test("a pause made in another window shows here too", async () => {
  engine.changes.mockClear()
  render(<Foot folded />)
  expect(await screen.findByRole("button", { name: "Pause all agents" })).toBeTruthy()
  engine.workspaces.paused.mockResolvedValue(true)
  engine.changes.mock.calls[0]![0]({ list: "pause" })
  expect(await screen.findByRole("button", { name: "Resume" })).toBeTruthy()
})
