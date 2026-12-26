import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({
  changes: vi.fn((_told: (item: { list: string }) => void) => () => {}),
  workspaces: { paused: vi.fn(), setPaused: vi.fn() },
  usage: { accounts: vi.fn(), readLimits: vi.fn() }
}))
vi.mock("../engine", () => ({ engine }))

import { SidebarFoot, usePaused } from "./sidebar-foot"
import { plansOf, rowsOf, toneOf } from "./usage-row"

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

const onUsage = vi.fn()
function Foot({ folded = false }: { folded?: boolean }) {
  const pause = usePaused()
  return <SidebarFoot folded={folded} place={null} here="/" paused={pause.paused} pending={0} onInbox={() => {}} onTogglePause={pause.toggle} onUsage={onUsage} onSettings={() => {}} />
}

test("the account closest to its limit comes first, signed-out ones are left out", () => {
  const rows = rowsOf([account("calm", [{ id: "five_hour", usedPercent: 10, resetsAt: null }]), account("busy", [{ id: "five_hour", usedPercent: 97, resetsAt: NOW + 1000 }]), account("out", [], { loggedIn: false })], NOW)
  expect(rows.map((r) => r.account.id)).toEqual(["busy", "calm"])
  expect(toneOf(rows[0]!.windows[0]!)).toBe("critical")
  const tones = rowsOf([account("x", [59, 60, 80].map((usedPercent, i) => ({ id: `${i + 1}440m`, usedPercent, resetsAt: null })))], NOW)[0]!.windows.map(toneOf)
  expect(tones).toEqual(["ok", "warning", "critical"])
})

test("with no AI connected there is a plain Usage button", async () => {
  render(<Foot />)
  expect(screen.getByRole("button", { name: "Usage" })).toBeTruthy()
})

for (const folded of [false, true])
  test(`each AI says its limits and opens Usage, and every window is read once they are known (folded: ${folded})`, async () => {
    onUsage.mockClear()
    const week = { id: "seven_day", usedPercent: 95, resetsAt: Date.now() + 2 * 86_400_000 }
    engine.usage.accounts.mockResolvedValueOnce([account("Claude", [week]), account("Gemini", [])])
    // What the reading brings: a turn's notice had only said the week.
    engine.usage.accounts.mockResolvedValue([account("Claude", [week, { id: "five_hour", usedPercent: 12, resetsAt: null }, { id: "model:Opus", usedPercent: 0, resetsAt: null }]), account("Gemini", [])])
    render(<Foot folded={folded} />)
    const claude = await screen.findByRole("button", { name: "Usage, Claude, Weekly 5% left, 5-hour 88% left" })
    expect(engine.usage.readLimits.mock.calls).toEqual([["Claude", false], ["Gemini", false]])
    fireEvent.keyDown(document.body, { key: "Tab" }) // a keyboard focus shows the tip too
    act(() => claude.focus())
    const tip = await screen.findByRole("tooltip")
    expect(tip.textContent).toContain("Weekly5% leftrenews in 2 d")
    expect(tip.textContent).not.toContain("Opus")
    fireEvent.click(claude)
    expect(onUsage).toHaveBeenCalledOnce()
  })

test("limits go by what they cover, the longest window outside", () => {
  const at = (id: string) => ({ id, usedPercent: 10, resetsAt: null })
  const plans = (ids: string[]) => plansOf(rowsOf([account("x", ids.map(at))], Date.now())[0]!.windows).map(([family, of]) => [family, of.map((w) => w.id)])
  expect(plans(["five_hour", "seven_day"])).toEqual([["", ["seven_day", "five_hour"]]])
  expect(plans(["300m:Gemini", "10080m:Gemini", "10080m:GPT"])).toEqual([["Gemini", ["10080m:Gemini", "300m:Gemini"]], ["GPT", ["10080m:GPT"]]])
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
