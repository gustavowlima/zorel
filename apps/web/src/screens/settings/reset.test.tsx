import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { setPlatform, type Platform } from "../../platform"
import { ResetZorel } from "./reset"
import { find } from "./search"

// A fake shell and engine: nothing here reaches either.
const call = vi.fn<(command: string, args?: unknown) => Promise<unknown>>()
const as = (kind: Platform["kind"]): Platform => ({ kind, call: call as never, openChannel: () => ({ id: new Promise(() => {}), mute() {} }), supports: () => kind === "tauri" })
const calls = () => call.mock.calls.map(([command, args]) => (command === "engine_request" ? `${(args as { method: string }).method} ${(args as { path: string }).path}` : command))
const engine = (answers: Record<string, unknown>) => call.mockImplementation(async (command, args) => {
  const key = command === "engine_request" ? (args as { method: string }).method : command
  if (answers[key] instanceof Error) throw answers[key]
  return answers[key]
})
let before: Platform

beforeEach(() => {
  before = setPlatform(as("tauri"))
  localStorage.setItem("zorel.firstRunDone", "1")
})
afterEach(() => {
  cleanup()
  setPlatform(before)
  localStorage.clear()
  call.mockReset()
})
const open = async () => fireEvent.click(await screen.findByRole("button", { name: "Reset…" }))
const type = (text: string) => fireEvent.change(screen.getByLabelText("Type “erase” to confirm"), { target: { value: text } })
const erase = () => screen.getByRole("button", { name: "Erase everything" }) as HTMLButtonElement

test("a team server, which has no reset, and a browser show nothing", async () => {
  engine({ GET: new Error("404") })
  const { container } = render(<ResetZorel />)
  await waitFor(() => expect(call).toHaveBeenCalled())
  expect(container.textContent).toBe("")
  cleanup()
  call.mockClear()
  setPlatform(as("web"))
  render(<ResetZorel />)
  expect(call).not.toHaveBeenCalled()
  const sections = [{ id: "storage", name: "Storage" }]
  expect(find("reset zorel", { sections, team: false }).map((f) => f.anchor)).toEqual(["Reset Zorel"])
  expect(find("reset zorel", { sections, team: true })).toEqual([])
})

test("it warns of working copies, waits for the typed word, clears this computer's choices and opens Zorel again", async () => {
  engine({ GET: { copies: 2 }, POST: { copies: 2 }, workspace_export: true })
  render(<ResetZorel />)
  await open()
  expect(screen.getByText(/2 working copies of projects/)).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Export" }))
  expect(await screen.findByText(/^Exported\./)).toBeTruthy()
  expect(erase().disabled).toBe(true)
  type("yes")
  expect(erase().disabled).toBe(true)
  type(" Erase ")
  expect(calls()).not.toContain("POST /api/workspace/reset")
  fireEvent.click(erase())
  await waitFor(() => expect(call).toHaveBeenCalledWith("quit_now", { again: true }, undefined), { timeout: 3000 })
  expect(calls().slice(-3)).toEqual(["POST /api/workspace/reset", "notify_prefs_set", "quit_now"])
  expect(localStorage.length).toBe(0)
})

test("a refused reset keeps this computer's choices and lets the person try again", async () => {
  engine({ GET: { copies: 0 }, POST: new Error("500") })
  render(<ResetZorel />)
  await open()
  expect(screen.queryByText(/working cop/)).toBeNull()
  type("erase")
  fireEvent.click(erase())
  expect(await screen.findByText("Couldn't start the reset. Try again.")).toBeTruthy()
  expect(localStorage.getItem("zorel.firstRunDone")).toBe("1")
  expect(calls()).not.toContain("quit_now")
})

test("when Zorel can't open itself again, the person is told to", async () => {
  engine({ GET: { copies: 0 }, POST: { copies: 0 }, quit_now: new Error("no shell") })
  render(<ResetZorel />)
  await open()
  type("erase")
  fireEvent.click(erase())
  expect(await screen.findByText(/Quit Zorel and open it again now/, undefined, { timeout: 3000 })).toBeTruthy()
})
