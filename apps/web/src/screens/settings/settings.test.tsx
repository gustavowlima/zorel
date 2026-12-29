import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

// The engine and the shell are fakes: no test reaches a real provider or the Rust process.
const settings = vi.hoisted(() => ({
  preferences: vi.fn(), setMaxRunning: vi.fn(), setMaxPerChat: vi.fn(), setMaxOpenTasks: vi.fn(), setMaxAutomatic: vi.fn(), setSessionMaxContext: vi.fn(), setMemoryModel: vi.fn(), setTimeProfile: vi.fn(), models: vi.fn(),
  accounts: vi.fn(), addAccount: vi.fn(), removeAccount: vi.fn(), signIn: vi.fn(), sendLoginCode: vi.fn(),
  keys: vi.fn(), setKey: vi.fn(), clis: vi.fn(), installCli: vi.fn(), cliInstalling: vi.fn(), audit: vi.fn(), storage: vi.fn(), cleanStorage: vi.fn(), importState: vi.fn(), cancelImport: vi.fn(),
  computer: vi.fn(), computerState: vi.fn(), startComputer: vi.fn(), restartComputer: vi.fn(), openComputerFolder: vi.fn(), eraseComputer: vi.fn(),
  desktop: vi.fn(), installDesktop: vi.fn(), openDesktopGuide: vi.fn(), runningApps: vi.fn(), installedApps: vi.fn(), suggestions: vi.fn(), setSuggestions: vi.fn(), serverVersion: vi.fn(async () => ({ current: null, latest: null, behind: false }))
}))
const agents = vi.hoisted(() => vi.fn(async (): Promise<{ model: string }[]> => []))
const readLimits = vi.hoisted(() => vi.fn(async () => ({})))
// The team section reads its members from settingsB.team; this file only checks where the route lands, so that read stays pending.
vi.mock("../../engine", () => ({ engine: { settings, usage: { readLimits }, settingsB: { team: () => new Promise(() => {}), devices: () => new Promise(() => {}) }, agents: { list: agents }, changes: () => () => {} } }))
const shellMock = vi.hoisted(() => ({
  appVersion: vi.fn(async () => "1.2.3"), checkUpdates: vi.fn(async () => "latest"), updateSource: vi.fn(async () => "ready"), opensAtLogin: vi.fn(async () => false), setOpensAtLogin: vi.fn(async (on: boolean) => on),
  setKeepAwake: vi.fn(async () => {}), notifyPrefs: vi.fn(async () => ({ enabled: true, sound: false })), setNotifyPrefs: vi.fn(async () => {}), sendTestNotice: vi.fn(async () => {}),
  playChime: vi.fn(async () => {}), hasNotifySettings: vi.fn(async () => false), openNotifySettings: vi.fn(async () => {}), openExternal: vi.fn(async () => {}),
  pickFolder: vi.fn(async (): Promise<string | null> => null), exportWorkspace: vi.fn(async () => true), importWorkspace: vi.fn(), appIcon: vi.fn(async () => null), isTeamServer: vi.fn(async () => false)
}))
vi.mock("./shell", async (original) => ({ ...(await original<typeof import("./shell")>()), shell: shellMock }))

import Audit from "./audit"
import { ComputerApps } from "./computer-apps"
import { OwnComputer } from "./computer"
import Providers from "./providers"
import Settings from "./index"
import Storage from "./storage"
import Suggestions from "./suggestions"
import { AboutGroup } from "./about"

const account = (over: Record<string, unknown> = {}) => ({ id: "a1", label: "Claude", kind: "subscription", provider: "claude", isDefault: true, installed: true, loggedIn: true, identity: "ana@x.test", loggingIn: false, limitedUntil: null, usage: null, createdAt: 1, ...over })
const page = (path: string, element: React.ReactNode) => render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/settings/providers/*" element={element} /><Route path="*" element={element} /></Routes></MemoryRouter>)

beforeEach(() => {
  readLimits.mockResolvedValue({})
  agents.mockResolvedValue([])
  settings.accounts.mockResolvedValue([account(), account({ id: "a2", label: "Work", isDefault: false, loggedIn: false, identity: null })])
  settings.keys.mockResolvedValue([{ name: "ANTHROPIC_API_KEY", set: false, fromEnv: false }])
  settings.models.mockResolvedValue([])
  settings.cliInstalling.mockResolvedValue({})
  settings.clis.mockResolvedValue([{ id: "claude", name: "Claude Code", version: null, latest: "2.0", keeper: "zorel", behind: false, update: false }])
  settings.removeAccount.mockResolvedValue(undefined)
  settings.setKey.mockResolvedValue(null)
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

test("provider details show the account notice only when adding an account", async () => {
  page("/settings/providers/claude", <Providers />)
  await screen.findByText("Work")
  expect(screen.getByRole("heading", { level: 1, name: "Claude" })).toBeTruthy()
  expect(screen.queryByText(/Using several subscriptions/)).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Add account" }))
  expect(screen.getByText(/Using several subscriptions/)).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
  expect(screen.queryByText(/Using several subscriptions/)).toBeNull()
})

test("removing an account asks first and never offers the default one", async () => {
  page("/settings/providers/claude", <Providers />)
  await screen.findByText("Work")
  expect(screen.queryByRole("button", { name: "Remove Claude?" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Remove Work?" }))
  expect(settings.removeAccount).not.toHaveBeenCalled()
  fireEvent.click(await screen.findByRole("button", { name: "Remove" }))
  await waitFor(() => expect(settings.removeAccount).toHaveBeenCalledWith("a2"))
})

test("a sign-in that prints a device code shows it in the window, beside a button that opens the page and one that copies its link", async () => {
  const write = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, "clipboard", { value: { writeText: write }, configurable: true })
  settings.signIn.mockResolvedValue({ url: "https://login.test/x", output: "Enter ABCD-1234 on the page" })
  page("/settings/providers/claude", <Providers />)
  fireEvent.click(await screen.findByRole("button", { name: "Sign in" }))
  const dialog = within(await screen.findByRole("dialog", { name: "Sign in to Claude" }))
  expect(await dialog.findByText("ABCD-1234")).toBeTruthy()
  expect(shellMock.openExternal).not.toHaveBeenCalled() // the code first, then the page
  fireEvent.click(dialog.getByRole("button", { name: "Copy" }))
  expect(write).toHaveBeenCalledWith("ABCD-1234")
  fireEvent.click(dialog.getByRole("button", { name: "Copy link" }))
  expect(write).toHaveBeenLastCalledWith("https://login.test/x")
  fireEvent.click(dialog.getByRole("button", { name: "Open the sign-in page" }))
  expect(shellMock.openExternal).toHaveBeenCalledWith("https://login.test/x")
  expect(dialog.queryByRole("button", { name: "Connect" })).toBeNull()
})

test("a sign-in that shows no device code asks for the code to paste; a refused one ends with Try again", async () => {
  settings.signIn.mockResolvedValue({ url: "https://login.test/x", output: "Paste the code from the page" })
  settings.sendLoginCode.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("404"))
  page("/settings/providers/claude", <Providers />)
  fireEvent.click(await screen.findByRole("button", { name: "Sign in" }))
  fireEvent.change(await screen.findByLabelText("Paste the code"), { target: { value: " 9f8e " } })
  fireEvent.click(screen.getByRole("button", { name: "Connect" }))
  await waitFor(() => expect(settings.sendLoginCode).toHaveBeenCalledWith("a2", "9f8e"))
  fireEvent.change(screen.getByLabelText("Paste the code"), { target: { value: "other" } })
  fireEvent.click(screen.getByRole("button", { name: "Connect" }))
  expect((await screen.findByRole("alert")).textContent).toContain("The sign-in isn't waiting anymore")
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  await waitFor(() => expect(settings.signIn).toHaveBeenCalledTimes(2))
})

test("a connected account reads its limits and shows every window; one signed out shows none", async () => {
  const resetsAt = Date.now() + 3_600_000
  readLimits.mockImplementation(async () => {
    settings.accounts.mockResolvedValue([account({ usage: { readAt: Date.now(), windows: [{ id: "five_hour", usedPercent: 42, resetsAt }, { id: "seven_day", usedPercent: 81, resetsAt: null }] } }), account({ id: "a2", label: "Work", isDefault: false, loggedIn: false })])
    return {}
  })
  page("/settings/providers/claude", <Providers />)
  expect(await screen.findByText("Reading the limits…")).toBeTruthy()
  const limits = within(await screen.findByTestId("limits-a1"))
  expect(await limits.findByText("42%")).toBeTruthy()
  expect(limits.getAllByRole("meter")).toHaveLength(2)
  expect(limits.getByText("81%").className).toContain("text-danger")
  expect(readLimits).toHaveBeenCalledTimes(1)
  expect(screen.queryByTestId("limits-a2")).toBeNull()
})

test("adding an account names it and signs it in, in one window that closes once it is in", async () => {
  const work = account({ id: "a9", label: "Claude · work", isDefault: false, loggedIn: false, identity: null })
  settings.addAccount.mockResolvedValue(work)
  settings.signIn.mockResolvedValue({ url: "https://login.test/x", output: "Paste the code from the page" })
  page("/settings/providers/claude", <Providers />)
  fireEvent.click(await screen.findByRole("button", { name: "Add account" }))
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: " Claude · work " } })
  settings.accounts.mockResolvedValue([account(), { ...work, loggingIn: true }])
  fireEvent.click(screen.getByRole("button", { name: "Add and sign in" }))
  expect(settings.addAccount).toHaveBeenCalledWith("claude", "Claude · work")
  expect(await screen.findByLabelText("Paste the code")).toBeTruthy()
  expect(settings.signIn).toHaveBeenCalledWith("a9")
  settings.accounts.mockResolvedValue([account(), { ...work, loggedIn: true, identity: "eva@x.test" }])
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), { timeout: 4000 })
  expect(screen.getByText("eva@x.test")).toBeTruthy()
})

test("a key set in the server's environment cannot be replaced here, and a saved key is sent trimmed", async () => {
  settings.keys.mockResolvedValue([{ name: "ANTHROPIC_API_KEY", set: true, fromEnv: true }])
  page("/settings/providers/claude", <Providers />)
  await screen.findByText("Set in the server's environment")
  expect(screen.queryByRole("button", { name: "Replace key" })).toBeNull()
  cleanup()
  settings.keys.mockResolvedValue([{ name: "ANTHROPIC_API_KEY", set: false, fromEnv: false }])
  page("/settings/providers/claude", <Providers />)
  fireEvent.click(await screen.findByRole("button", { name: "Add key" }))
  fireEvent.change(screen.getAllByPlaceholderText("Paste the key")[0]!, { target: { value: " sk-test " } })
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await waitFor(() => expect(settings.setKey).toHaveBeenCalledWith("ANTHROPIC_API_KEY", "sk-test"))
})

test("the agent CLI offers Install until it is there, then Check now", async () => {
  settings.installCli.mockResolvedValue(null)
  page("/settings/providers/claude", <Providers />)
  fireEvent.click(await screen.findByRole("button", { name: /Install/ }))
  await waitFor(() => expect(settings.installCli).toHaveBeenCalledWith("claude"))
  cleanup()
  settings.clis.mockResolvedValue([{ id: "claude", name: "Claude Code", version: "1.0", latest: "1.0", keeper: "zorel", behind: false, update: false }])
  page("/settings/providers/claude", <Providers />)
  expect(await screen.findByRole("button", { name: /Check now/ })).toBeTruthy()
})

test("an update says how much has arrived, then that it is done; one under way is joined on coming back", async () => {
  const opencode = (version: string) => [{ id: "opencode", name: "OpenCode", version, latest: "2.6.7", keeper: "zorel", behind: version !== "2.6.7", update: version !== "2.6.7" }]
  settings.clis.mockResolvedValue(opencode("2.1.4"))
  let finish = () => {}
  settings.installCli.mockReturnValue(new Promise<void>((done) => (finish = done)))
  settings.cliInstalling.mockResolvedValue({ opencode: 0.42 })
  page("/settings/providers/opencode", <Providers />)
  expect(await screen.findByText("42%")).toBeTruthy() // nobody pressed Update here: it was already under way
  expect(settings.installCli).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole("button", { name: /Update to/ })).toBeNull()
  settings.clis.mockResolvedValue(opencode("2.6.7"))
  finish()
  expect((await screen.findByRole("status")).textContent).toBe("Version 2.6.7 is installed.")
  expect(screen.queryByText("42%")).toBeNull()
})

test("the provider list says a failed read and offers to try again", async () => {
  settings.accounts.mockRejectedValue(new Error("down"))
  page("/settings/providers", <Providers />)
  expect(await screen.findByText("Couldn't read the providers")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy()
})

test("the list has one row per provider: how many accounts are connected and how many agents run on it", async () => {
  settings.accounts.mockResolvedValue([account(), account({ id: "a2", label: "Work", isDefault: false }), account({ id: "a3", label: "Old", isDefault: false, loggedIn: false })])
  agents.mockResolvedValue([{ model: "claude-cli/opus" }, { model: "anthropic/opus" }, { model: "codex-cli/gpt" }])
  page("/settings/providers", <Providers />)
  expect(await screen.findByText("2 accounts connected · 2 agents use it")).toBeTruthy()
  expect(screen.getAllByRole("button", { name: "Manage" })).toHaveLength(1)
})

test("a CLI that is not installed offers Install and says it once: no raw model id, no second state", async () => {
  settings.models.mockResolvedValue([{ id: "opencode/default", provider: "opencode", kind: "subscription", available: false, hint: "" }])
  page("/settings/providers", <Providers />)
  expect(await screen.findByRole("button", { name: "Install: OpenCode" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Install: Gemini CLI" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Check again: Ollama" })).toBeTruthy()
  cleanup()
  page("/settings/providers/opencode", <Providers />)
  expect(await screen.findByText("Not installed")).toBeTruthy()
  expect(screen.queryByText("Not connected")).toBeNull()
  expect(screen.queryByText("opencode/default")).toBeNull()
})

test("without its program, a subscription offers Install first and no sign-in that can't work; a key still can", async () => {
  settings.accounts.mockResolvedValue([account({ provider: "codex", label: "Codex", installed: false, loggedIn: false, identity: null })])
  settings.clis.mockResolvedValue([{ id: "codex", name: "Codex", version: null, latest: "1.0", keeper: null, behind: false, update: false }])
  page("/settings/providers", <Providers />)
  expect(await screen.findByRole("button", { name: "Install: ChatGPT" })).toBeTruthy()
  cleanup()
  page("/settings/providers/chatgpt", <Providers />)
  const install = await screen.findByRole("button", { name: /^Install/ })
  expect(screen.getByText("Not installed")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull()
  expect(install.compareDocumentPosition(screen.getByRole("button", { name: "Add key" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test("suggestions show the engine's choice and send the new one", async () => {
  settings.suggestions.mockResolvedValue({ enabled: null })
  settings.setSuggestions.mockResolvedValue({ enabled: true })
  render(<MemoryRouter><Suggestions /></MemoryRouter>)
  const toggle = (await screen.findByRole("switch", { name: "Suggest what to do today" })) as HTMLInputElement
  await waitFor(() => expect(toggle.disabled).toBe(false))
  expect(toggle.checked).toBe(false)
  fireEvent.click(toggle)
  await waitFor(() => expect(settings.setSuggestions).toHaveBeenCalledWith(true))
})

const report = { measuredAt: Date.now(), total: 5000, free: 1_000_000, categories: [{ id: "history", bytes: 4000 }, { id: "backups", bytes: 1000 }], projects: [], chats: [{ id: "c1", title: "Big chat", projectId: null, bytes: 4000, files: 2, messages: 9 }], cleanup: [{ id: "backups", bytes: 1000 }, { id: "orphans", bytes: 0 }] }

test("storage cleans only after asking, and hides empty cleanup options", async () => {
  settings.storage.mockResolvedValue(report)
  settings.importState.mockResolvedValue({ pending: false })
  settings.cleanStorage.mockResolvedValue({ ...report, cleanup: [] })
  render(<MemoryRouter><Storage /></MemoryRouter>)
  expect(await screen.findByText("Big chat")).toBeTruthy()
  expect(screen.queryByText(/Files of deleted chats and projects/)).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Delete old backups" }))
  expect(settings.cleanStorage).not.toHaveBeenCalled()
  fireEvent.click(await screen.findByRole("button", { name: "Delete" }))
  await waitFor(() => expect(settings.cleanStorage).toHaveBeenCalledWith("backups"))
  await waitFor(() => expect(screen.queryByText("Free up space")).toBeNull())
})

test("moving the workspace isn't offered to someone the server refuses it to", async () => {
  settings.storage.mockResolvedValue(report)
  settings.importState.mockRejectedValue(new Error("owners_only"))
  render(<MemoryRouter><Storage /></MemoryRouter>)
  expect(await screen.findByText("Big chat")).toBeTruthy()
  expect(screen.queryByText("Data transfer")).toBeNull()
  expect(screen.queryByRole("button", { name: /export/i })).toBeNull()
})

test("a pending import can be cancelled", async () => {
  settings.storage.mockResolvedValue(report)
  settings.importState.mockResolvedValue({ pending: true, projects: 2, chats: 5 })
  settings.cancelImport.mockResolvedValue(undefined)
  render(<MemoryRouter><Storage /></MemoryRouter>)
  expect(await screen.findByText(/Projects: 2 · Chats: 5/)).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Cancel import" }))
  await waitFor(() => expect(settings.cancelImport).toHaveBeenCalled())
})

const entry = (over: Record<string, unknown> = {}) => ({ id: "e1", at: Date.now(), action: "agent.updated", actor: { type: "user", id: "u" }, target: { type: "agent", id: "a", name: "Duda" }, outcome: "success", reason: null, changes: [{ field: "model", before: "sonnet", after: "opus" }], ...over })

test("the audit log groups by day, opens a change to its fields and says when nothing matches", async () => {
  settings.audit.mockResolvedValue({ entries: [entry()], total: 1, page: 0, pageSize: 50 })
  render(<Audit />)
  expect(await screen.findByText("Changed the agent Duda")).toBeTruthy()
  expect(screen.getByText("Today")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Details" }))
  expect(screen.getByText("Model")).toBeTruthy()
  expect(screen.getByText("opus")).toBeTruthy()
  cleanup()
  settings.audit.mockResolvedValue({ entries: [], total: 0, page: 0, pageSize: 50 })
  render(<Audit />)
  expect(await screen.findByText("Nothing changed yet")).toBeTruthy()
})

test("the audit's kind filter asks the server", async () => {
  settings.audit.mockResolvedValue({ entries: [], total: 0, page: 0, pageSize: 50 })
  render(<Audit />)
  await screen.findByText("Nothing changed yet")
  fireEvent.click(screen.getAllByRole("button", { name: /All changes/ })[0]!)
  fireEvent.click(await screen.findByRole("option", { name: "Providers" }))
  await waitFor(() => expect(settings.audit).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "providers" })))
  expect(await screen.findByText("No change matches")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Clear filters" })).toBeTruthy()
})

test("the own computer shows the container controls only once the engine is known, and lends folders once", async () => {
  settings.computer.mockResolvedValue({ engine: "podman", problem: null })
  settings.computerState.mockResolvedValue({ state: "running", problem: null })
  shellMock.pickFolder.mockResolvedValue("/Users/me/site")
  const change = vi.fn()
  const { rerender } = render(<OwnComputer agentId="a1" own lent={[]} onChange={change} />)
  expect(await screen.findByText("Lent folders")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Restart" })).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Start" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: /Lend folder/ }))
  await waitFor(() => expect(change).toHaveBeenCalledWith({ own: true, lent: ["/Users/me/site"] }))
  rerender(<OwnComputer agentId="a1" own lent={["/Users/me/site"]} onChange={change} />)
  fireEvent.click(screen.getByRole("button", { name: "Stop lending /Users/me/site" }))
  expect(change).toHaveBeenLastCalledWith({ own: true, lent: [] })
})

test("a new agent has no computer to show yet, and off it says what it is", async () => {
  settings.computer.mockResolvedValue({ engine: "docker", problem: null })
  render(<OwnComputer agentId={null} own lent={[]} onChange={() => {}} />)
  await screen.findByText(/Docker/)
  expect(screen.queryByRole("button", { name: "Open folder" })).toBeNull()
  cleanup()
  const change = vi.fn()
  render(<OwnComputer agentId="a1" own={false} lent={["/srv/site"]} onChange={change} />)
  expect(screen.getByText(/An extra computer/)).toBeTruthy()
  fireEvent.click(screen.getByRole("switch", { name: "Isolated Linux" }))
  expect(change).toHaveBeenCalledWith({ own: true, lent: ["/srv/site"] })
})

test("computer apps: not installed offers the install; chosen apps are rows at a level", async () => {
  settings.desktop.mockResolvedValue({ supported: true, installed: false, version: "0.4", accessibility: null, suggestion: null })
  const { unmount } = render(<ComputerApps apps={[]} onChange={() => {}} />)
  expect(await screen.findByText("Needs agent-desktop")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Install" })).toBeTruthy()
  unmount()
  settings.desktop.mockResolvedValue({ supported: true, installed: true, version: "0.4", accessibility: "denied", suggestion: "Open System Settings" })
  settings.installedApps.mockResolvedValue([{ name: "Notes", path: null }])
  settings.runningApps.mockResolvedValue([])
  const change = vi.fn()
  render(<ComputerApps apps={[{ name: "Notes", level: "read" }]} onChange={change} />)
  expect(await screen.findByText("Needs the Accessibility permission")).toBeTruthy()
  fireEvent.click(screen.getByRole("radio", { name: "Read and use" }))
  expect(change).toHaveBeenCalledWith([{ name: "Notes", level: "use" }])
  fireEvent.click(screen.getByRole("button", { name: "Remove Notes" }))
  expect(change).toHaveBeenLastCalledWith([])
})

test("computer apps: an unsupported system says so", async () => {
  settings.desktop.mockResolvedValue({ supported: false, installed: false, version: "", accessibility: null, suggestion: null })
  render(<ComputerApps apps={[]} onChange={() => {}} />)
  expect(await screen.findByText("Not available on this system.")).toBeTruthy()
})

test("the update check shows what the shell answered and waits while it runs", async () => {
  let answer: (v: string) => void = () => {}
  shellMock.checkUpdates.mockReturnValue(new Promise((r) => (answer = r)) as never)
  render(<AboutGroup />)
  await screen.findByText("Version 1.2.3")
  fireEvent.click(screen.getByRole("button", { name: "Check now" }))
  await waitFor(() => expect((screen.getByRole("button", { name: "Check now" }) as HTMLButtonElement).disabled).toBe(true))
  answer("latest")
  expect(await screen.findByText("Up to date")).toBeTruthy()
})

test("a version on its way turns into a restart, or into a check that failed", async () => {
  shellMock.checkUpdates.mockResolvedValue("found")
  const says = (detail: string | null) => act(() => void window.dispatchEvent(new CustomEvent("zorel:update", { detail })))
  render(<AboutGroup />)
  fireEvent.click(await screen.findByRole("button", { name: "Check now" }))
  expect(await screen.findByText("A new version is on its way")).toBeTruthy()
  says(null)
  expect(screen.queryByText("A new version is on its way")).toBeNull()
  says("1.2.4")
  expect(screen.getByText("Zorel 1.2.4 is ready.")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Restart now" })).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Check now" })).toBeNull()
})

test("a build that can't update itself offers the install command, and no check", async () => {
  shellMock.updateSource.mockResolvedValueOnce("noFeed")
  const writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
  render(<AboutGroup />)
  expect(await screen.findByText(/can't update itself/)).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Check now" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Copy command" }))
  expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy()
  expect(writeText).toHaveBeenCalledWith("curl -fsSL https://zorel.dev/install | sh")
  fireEvent.click(screen.getByRole("button", { name: "Open zorel.dev" }))
  expect(shellMock.openExternal).toHaveBeenCalledWith("https://zorel.dev")
  expect(shellMock.checkUpdates).not.toHaveBeenCalled()
})

test("the settings search opens what it found, and Team is hidden off a team server", async () => {
  settings.preferences.mockResolvedValue({ failoverTermsAcceptedAt: null, failover: [], paused: false, nativeSkills: false, maxRunning: 4, maxPerChat: 0, maxOpenTasks: 4, maxAutomaticPerHour: 30, sessionMaxContext: 60_000, memoryModel: "", timeProfile: { timeZone: "UTC", quietHours: null, dayStartMinutes: 540, dayStartSet: null, learned: 0 } })
  settings.suggestions.mockResolvedValue({ enabled: false })
  render(<MemoryRouter initialEntries={["/settings"]}><Routes><Route path="/settings/*" element={<Settings />} /></Routes></MemoryRouter>)
  expect(screen.queryByRole("link", { name: "Team" })).toBeNull()
  expect(screen.getByRole("link", { name: "Providers" })).toBeTruthy()
  const search = () => (fireEvent.click(screen.getByRole("button", { name: "Search settings" })), screen.getByRole("combobox", { name: "Search settings" }))
  fireEvent.change(search(), { target: { value: "suggest" } })
  const option = await screen.findByRole("option", { name: /Suggest what to do today/ })
  fireEvent.click(option)
  expect(await screen.findByRole("switch", { name: "Suggest what to do today" })).toBeTruthy()
  expect(screen.queryByRole("combobox", { name: "Search settings" })).toBeNull() // the pick closes the search
  fireEvent.change(search(), { target: { value: "zzzzqq" } })
  expect(await screen.findByText("Nothing found for “zzzzqq”")).toBeTruthy()
})

// Shows where the router is, so a redirect is visible even when the page it lands on would draw fine.
function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>
}

test("a team section opened by its link waits for the team-server answer instead of redirecting to General", async () => {
  let answer: (on: boolean) => void = () => {}
  shellMock.isTeamServer.mockImplementationOnce(() => new Promise<boolean>((resolve) => { answer = resolve }))
  render(<MemoryRouter initialEntries={["/settings/team"]}><Routes><Route path="/settings/*" element={<><Settings /><Where /></>} /></Routes></MemoryRouter>)
  expect(screen.getByTestId("where").textContent).toBe("/settings/team")
  answer(true)
  expect(await screen.findByRole("link", { name: "Team" })).toBeTruthy()
  expect(screen.getByTestId("where").textContent).toBe("/settings/team")
})

test("a provider whose CLI is out of date says so in its line, not only in the amber colour", async () => {
  settings.clis.mockResolvedValue([{ id: "opencode", name: "OpenCode", version: "0.9", latest: "1.0", keeper: "zorel", behind: true, update: true }])
  page("/settings/providers", <Providers />)
  const card = (await screen.findByText("OpenCode")).closest(".zr-set-row") as HTMLElement
  const line = within(card).getByText(/update available$/)
  expect(line.classList.contains("zr-set-warn")).toBe(true)
})

test("notifications: Test answers 'Sent', a failure is said, and the sound waits for the notices", async () => {
  const { NotifyGroup } = await import("./notify")
  render(<NotifyGroup />)
  fireEvent.click(await screen.findByRole("button", { name: "Send a test notice" }))
  expect(await screen.findByText("Sent")).toBeTruthy()
  shellMock.sendTestNotice.mockRejectedValueOnce(new Error("blocked"))
  fireEvent.click(screen.getByRole("button", { name: "Send a test notice" }))
  expect(await screen.findByText(/The system blocked it/)).toBeTruthy()
  fireEvent.click(screen.getByRole("switch", { name: "Notify me when an agent needs me" }))
  expect(screen.getByText("Turn notices on to use the sound.")).toBeTruthy()
  expect((screen.getByRole("switch", { name: "Play a sound" }) as HTMLInputElement).disabled).toBe(true)
})

test("notifications and devices are their own sections", async () => {
  shellMock.isTeamServer.mockResolvedValue(true)
  render(<MemoryRouter initialEntries={["/settings/general"]}><Routes><Route path="/settings/*" element={<Settings />} /></Routes></MemoryRouter>)
  expect(await screen.findByRole("link", { name: "Notifications" })).toBeTruthy()
  expect(await screen.findByRole("link", { name: "Devices" })).toBeTruthy()
  expect(screen.getByRole("link", { name: "Team" })).toBeTruthy()
})
