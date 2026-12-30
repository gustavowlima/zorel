import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter, useLocation } from "react-router"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const routine = (over: Record<string, unknown>) => ({
  id: "r1", agentId: "a1", chatId: "c1", name: "Morning brief", prompt: "p", cron: "0 9 * * 1-5", token: null, watch: null, enabled: true,
  nextRunAt: Date.now() + 3_600_000, lastRunAt: null, lastStatus: null, createdAt: 0, onDayStart: false, dayRanOn: null, lookFirst: false,
  delivery: { channels: [] }, tell: "something", urgent: false, ...over
})
const engine = vi.hoisted(() => ({
  routines: { list: vi.fn(), servers: vi.fn(), waitingChats: vi.fn(), time: vi.fn(), update: vi.fn(), run: vi.fn(), remove: vi.fn(), week: vi.fn(), history: vi.fn() },
  agents: { list: vi.fn() },
  changes: () => () => {}
}))
vi.mock("../../engine", () => ({ engine }))

import { clearResourceCache } from "../../state/resource"
import { RoutinesHome } from "./routines-home"

beforeEach(() => {
  clearResourceCache()
  localStorage.clear()
  engine.routines.servers.mockResolvedValue([])
  engine.routines.waitingChats.mockResolvedValue([])
  engine.routines.time.mockResolvedValue({ timeZone: "UTC", quietHours: null, dayStartMinutes: 540, dayStartSet: null, learned: 0 })
  engine.routines.week.mockResolvedValue({ runs: [], planned: [] })
  engine.routines.history.mockResolvedValue([])
  engine.routines.update.mockResolvedValue({})
  engine.routines.run.mockResolvedValue({})
  engine.agents.list.mockResolvedValue([{ id: "a1", name: "Duda", color: null, archivedAt: null, projectId: null }])
})
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals() })

const Where = () => <output>{useLocation().pathname}</output>
const open = () => render(<MemoryRouter><RoutinesHome /></MemoryRouter>)

describe("routines home", () => {
  test("the list view says there are none yet when the engine has no routines", async () => {
    engine.routines.list.mockResolvedValue([])
    localStorage.setItem("zorel.routines.list", "1")
    open()
    expect(await screen.findByText("No routines yet")).toBeTruthy()
  })

  test("the week opens first and shows a coming run of a routine", async () => {
    const at = new Date(); at.setHours(12, 0, 0, 0)
    engine.routines.list.mockResolvedValue([routine({})])
    engine.routines.week.mockResolvedValue({ runs: [], planned: [{ routineId: "r1", at: at.getTime() }] })
    open()
    expect(await screen.findByRole("button", { name: /Morning brief: Next/ })).toBeTruthy()
  })

  test("a phone opens on the list, and a tap on a name opens the routine", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 760px)", addEventListener() {}, removeEventListener() {} }))
    engine.routines.list.mockResolvedValue([routine({})])
    render(<MemoryRouter><RoutinesHome /><Where /></MemoryRouter>)
    fireEvent.click(await screen.findByRole("button", { name: /^Morning brief.*Duda/ }))
    expect(screen.getByRole("status").textContent).toBe("/routines/r1")
  })

  test("a week that fails to load takes the calendar's place, in words, and Try again brings it back", async () => {
    engine.routines.list.mockResolvedValue([routine({})])
    engine.routines.week.mockRejectedValueOnce(new Error("500 Internal Server Error"))
    open()
    expect(await screen.findByText("Couldn't load the routines.")).toBeTruthy()
    expect(screen.queryByText(/500/)).toBeNull()
    expect(screen.queryByText("Your day starts")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByText("Your day starts")).toBeTruthy()
  })

  test("a late overlapping card can be dragged into the final quarter hour and opened separately", async () => {
    const at = new Date(); at.setHours(23, 15, 0, 0)
    engine.routines.list.mockResolvedValue([routine({ name: "Night brief", cron: "15 23 * * *" }), routine({ id: "r2", name: "Night report" })])
    engine.routines.week.mockResolvedValue({ runs: [], planned: ["r1", "r2"].map((routineId) => ({ routineId, at: at.getTime() })) })
    open()
    const brief = await screen.findByRole("button", { name: /Night brief: Next · 23:15/ })
    const report = screen.getByRole("button", { name: /Night report: Next · 23:15/ })
    expect(brief.style.right).toBe(report.style.left)

    fireEvent.pointerDown(brief, { pointerId: 1, button: 0, clientY: 10 })
    fireEvent.pointerMove(window, { pointerId: 1, clientY: 32 })
    fireEvent.pointerUp(window, { pointerId: 1, clientY: 32 })
    fireEvent.click(brief, { detail: 1 })
    await waitFor(() => expect(engine.routines.update).toHaveBeenCalledWith("r1", { cron: "45 23 * * *" }))
    expect(screen.queryByRole("dialog")).toBeNull()

    fireEvent.click(report)
    expect(await screen.findByRole("dialog", { name: "Night report" })).toBeTruthy()
  })

  test("the agenda lists a routine under its day; pausing it patches the routine and offers Undo", async () => {
    engine.routines.list.mockResolvedValue([routine({})])
    localStorage.setItem("zorel.routines.list", "1")
    open()
    expect(await screen.findByText("Morning brief")).toBeTruthy()
    fireEvent.click(screen.getByRole("switch", { name: "Morning brief on" }))
    await waitFor(() => expect(engine.routines.update).toHaveBeenCalledWith("r1", { enabled: false }))
    expect(await screen.findByText(/Routine paused/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Undo" }))
    await waitFor(() => expect(engine.routines.update).toHaveBeenLastCalledWith("r1", { enabled: true }))
  })

  test("a failure that repeats is one red line under Needs attention, with how many times", async () => {
    engine.routines.list.mockResolvedValue([routine({})])
    engine.routines.week.mockResolvedValue({ planned: [], runs: [1, 2, 3].map((n) => ({ id: `x${n}`, routineId: "r1", createdAt: Date.now() - n * 1000, outcome: "needs", summary: "The run failed: no network", deliveredAt: null, readAt: null })) })
    localStorage.setItem("zorel.routines.list", "1")
    open()
    expect(await screen.findByRole("heading", { name: "Needs attention" })).toBeTruthy()
    expect((await screen.findAllByText("Failed: no network")).length).toBeGreaterThan(0)
    expect(screen.getByText(/3 times in a row/)).toBeTruthy()
  })

  test("Run now starts the run; when the engine refuses, the page says so", async () => {
    engine.routines.list.mockResolvedValue([routine({})])
    engine.routines.run.mockRejectedValue(new Error("no"))
    localStorage.setItem("zorel.routines.list", "1")
    open()
    fireEvent.click(await screen.findByRole("button", { name: /Morning brief.*actions|actions.*Morning brief/i }))
    fireEvent.click(await screen.findByRole("menuitem", { name: "Run now" }))
    await waitFor(() => expect(engine.routines.run).toHaveBeenCalledWith("r1"))
    expect(await screen.findByText("Couldn't start the run.")).toBeTruthy()
  })
})
