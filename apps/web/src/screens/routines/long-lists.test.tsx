// The long lists mount only the rows in view: the agenda's routines and a routine's history.
import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { fakeViewport } from "../../components/virtual-test-layout"

const routine = (i: number) => ({
  id: `r${i}`, agentId: "a1", chatId: "c1", name: `Routine ${i}`, prompt: "p", cron: "0 9 * * 1-5", token: null, watch: null, enabled: true,
  nextRunAt: Date.now() + 3_600_000, lastRunAt: null, lastStatus: null, createdAt: 0, onDayStart: false, dayRanOn: null, lookFirst: false,
  delivery: { channels: [] }, tell: "something", urgent: false
})
const run = (i: number) => ({ id: `run${i}`, routineId: "r0", createdAt: 1_000_000 - i, trigger: "schedule", state: "done", outcome: "ok", summary: `Run ${i}`, triageTokens: 0, cost: null, version: null, messageId: null })

const engine = vi.hoisted(() => ({
  routines: { list: vi.fn(), servers: vi.fn(), waitingChats: vi.fn(), time: vi.fn(), update: vi.fn(), run: vi.fn(), remove: vi.fn(), week: vi.fn(), history: vi.fn(), clearHistory: vi.fn() },
  agents: { list: vi.fn() },
  changes: () => () => {}
}))
vi.mock("../../engine", () => ({ engine }))

import { RoutinesHome } from "./routines-home"
import { RoutineSheet } from "./routine-sheet"

beforeEach(() => {
  localStorage.clear()
  fakeViewport()
  engine.routines.servers.mockResolvedValue([])
  engine.routines.waitingChats.mockResolvedValue([])
  engine.routines.time.mockResolvedValue({ timeZone: "UTC", quietHours: null, dayStartMinutes: 540, dayStartSet: null, learned: 0 })
  engine.routines.week.mockResolvedValue({ runs: [], planned: [] })
  engine.agents.list.mockResolvedValue([{ id: "a1", name: "Duda", color: null, archivedAt: null, projectId: null }])
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

test("500 routines in the agenda mount only the rows in view, keyed", async () => {
  engine.routines.list.mockResolvedValue(Array.from({ length: 500 }, (_, i) => routine(i)))
  localStorage.setItem("zorel.routines.list", "1")
  const { container } = render(<MemoryRouter><RoutinesHome /></MemoryRouter>)
  await screen.findByText("Routine 0")
  const rows = container.querySelectorAll(".rt-list[role=list] [role=listitem][data-key]")
  expect(rows.length).toBeGreaterThan(0)
  expect(rows.length).toBeLessThan(60)
  expect(screen.queryByText("Routine 499")).toBeNull()
})

test("500 runs in a routine's history mount only the rows in view", async () => {
  engine.routines.history.mockResolvedValue(Array.from({ length: 500 }, (_, i) => run(i)))
  const around = { routines: [routine(0)], agents: [{ id: "a1", name: "Duda", color: null, archivedAt: null, projectId: null }], servers: [], waiting: new Set<string>(), dayStart: 540, quiet: null }
  const { baseElement } = render(<MemoryRouter><RoutineSheet around={around as never} routineId="r0" error={null} onClose={() => {}} onRun={() => {}} onToggle={() => {}} /></MemoryRouter>)
  await screen.findByText("Run 0")
  const rows = baseElement.querySelectorAll(".rt-history [data-key]")
  expect(rows.length).toBeGreaterThan(0)
  expect(rows.length).toBeLessThan(60)
  expect(screen.queryByText("Run 499")).toBeNull()
})
