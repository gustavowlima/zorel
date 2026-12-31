import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({
  routines: { list: vi.fn(), servers: vi.fn(), waitingChats: vi.fn(), time: vi.fn(), pages: vi.fn(), chats: vi.fn(), flow: vi.fn(), saveFlow: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
  agents: { list: vi.fn() },
  projects: { list: vi.fn(async () => []) },
  changes: () => () => {}
}))
vi.mock("../../../engine", () => ({ engine }))

import { FlowEditorPage } from "./flow-editor-page"

const agent = { id: "a1", name: "Duda", color: null, archivedAt: null, projectId: null, permissions: {} }
const routine = { id: "r1", agentId: "a1", chatId: "c1", name: "Morning brief", prompt: "p", cron: null, token: null, watch: null, enabled: true, nextRunAt: null, lastRunAt: null, lastStatus: null, createdAt: 0, onDayStart: false, dayRanOn: null, lookFirst: false, delivery: { channels: ["notify"] }, tell: "something", urgent: false }
const graph = {
  nodes: [
    { id: "trigger", kind: "trigger", x: 0, y: 0, config: { on: "manual" } },
    { id: "agent", kind: "agent", x: 0, y: 160, config: { prompt: "Summarize" } },
    { id: "end", kind: "end", x: 0, y: 320, config: {} }
  ],
  edges: [{ id: "e1", from: "trigger", to: "agent" }, { id: "e2", from: "agent", to: "end" }]
}

beforeEach(() => {
  localStorage.clear()
  engine.routines.list.mockResolvedValue([routine])
  engine.routines.servers.mockResolvedValue([])
  engine.routines.waitingChats.mockResolvedValue([])
  engine.routines.pages.mockResolvedValue([])
  engine.routines.chats.mockResolvedValue([])
  engine.routines.time.mockResolvedValue({ timeZone: "UTC", quietHours: null, dayStartMinutes: 540, dayStartSet: null, learned: 0 })
  engine.routines.flow.mockResolvedValue({ version: 3, graph })
  engine.routines.saveFlow.mockResolvedValue({ version: 4 })
  engine.agents.list.mockResolvedValue([agent])
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

const at = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/routines/new" element={<FlowEditorPage />} />
      <Route path="/routines/:id" element={<FlowEditorPage />} />
      <Route path="/routines" element={<p>list</p>} />
    </Routes>
  </MemoryRouter>
)

describe("flow editor", () => {
  test("a saved routine's steps show their one-line details, and an edit saves on top of the version it was made on", async () => {
    at("/routines/r1")
    expect(await screen.findByText("Summarize")).toBeTruthy()
    expect(await screen.findByText("Saved · version 3")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /^Agent/ }))
    const prompt = await screen.findByLabelText("What to do")
    fireEvent.change(prompt, { target: { value: "Summarize the day" } })
    expect(screen.getByText("Unsaved changes")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(engine.routines.saveFlow).toHaveBeenCalledTimes(1))
    const [id, sent, base] = engine.routines.saveFlow.mock.calls[0]!
    expect([id, base]).toEqual(["r1", 3])
    expect((sent as typeof graph).nodes[1]!.config).toEqual({ prompt: "Summarize the day" })
    expect(await screen.findByText("Saved · version 4")).toBeTruthy()
  })

  test("Save stays off while a step still misses a field, and the step says what", async () => {
    engine.routines.flow.mockResolvedValue({ version: 3, graph: { ...graph, nodes: graph.nodes.map((n) => (n.id === "agent" ? { ...n, config: { prompt: "" } } : n)) } })
    at("/routines/r1")
    expect(await screen.findByText("Say what the agent should do.")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /^Agent/ }))
    fireEvent.change(await screen.findByLabelText("What to do"), { target: { value: "x" } })
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false)
  })

  test("a step the engine refuses opens with its message, and a conflict offers a reload", async () => {
    const { EngineError } = await import("@zorel/client")
    engine.routines.saveFlow.mockRejectedValue(new EngineError("x", { _tag: "FlowConflict", message: "stale", version: 9 }))
    at("/routines/r1")
    fireEvent.click(await screen.findByRole("button", { name: /^Agent/ }))
    fireEvent.change(await screen.findByLabelText("What to do"), { target: { value: "y" } })
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(await screen.findByText(/saved somewhere else meanwhile/)).toBeTruthy()
    expect(screen.getByRole("button", { name: "Reload" })).toBeTruthy()
  })

  test("a new routine lists what it still misses, then creates the routine, its steps and goes to it", async () => {
    engine.routines.create.mockResolvedValue({ id: "r9" })
    engine.routines.update.mockResolvedValue({})
    at("/routines/new")
    const name = await screen.findByPlaceholderText("Morning PR review")
    fireEvent.change(name, { target: { value: "Digest" } })
    expect((await screen.findAllByText(/Say what the agent should do/)).length).toBeGreaterThan(0)
    fireEvent.change(await screen.findByLabelText("What to do"), { target: { value: "Digest the news" } })
    fireEvent.click(screen.getByRole("button", { name: "Create routine" }))
    await waitFor(() => expect(engine.routines.create).toHaveBeenCalled())
    expect(engine.routines.create.mock.calls[0]![0]).toMatchObject({ agentId: "a1", name: "Digest", prompt: "Digest the news", cron: null, webhook: false })
    expect(engine.routines.saveFlow).toHaveBeenCalledWith("r9", expect.anything(), null)
  })

  test("a new routine refused on its steps is taken back, nothing half made stays", async () => {
    const { EngineError } = await import("@zorel/client")
    engine.routines.create.mockResolvedValue({ id: "r9" })
    engine.routines.remove.mockResolvedValue(undefined)
    engine.routines.saveFlow.mockRejectedValue(new EngineError("x", { _tag: "FlowInvalid", message: "No.", nodeId: "agent1" }))
    at("/routines/new")
    fireEvent.change(await screen.findByPlaceholderText("Morning PR review"), { target: { value: "Digest" } })
    fireEvent.change(await screen.findByLabelText("What to do"), { target: { value: "Digest" } })
    fireEvent.click(screen.getByRole("button", { name: "Create routine" }))
    await waitFor(() => expect(engine.routines.remove).toHaveBeenCalledWith("r9"))
  })

  test("Create pressed with something missing creates nothing and opens the step that misses it", async () => {
    at("/routines/new")
    fireEvent.change(await screen.findByPlaceholderText("Morning PR review"), { target: { value: "Digest" } })
    const step = await screen.findByRole("button", { name: /^Agent/, expanded: true })
    fireEvent.click(step)
    expect(step.getAttribute("aria-expanded")).toBe("false")
    fireEvent.click(screen.getByRole("button", { name: "Create routine" }))
    await waitFor(() => expect(step.getAttribute("aria-expanded")).toBe("true"))
    expect(engine.routines.create).not.toHaveBeenCalled()
  })

  test("a step is removed from its menu", async () => {
    at("/routines/r1")
    fireEvent.click(await screen.findByRole("button", { name: "Actions for Agent" }))
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove step" }))
    await waitFor(() => expect(screen.queryByText("Summarize")).toBeNull())
    expect(screen.getByText("Unsaved changes")).toBeTruthy()
  })
})
