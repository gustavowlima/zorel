import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router"
import { afterEach, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({ routines: { runDetail: vi.fn(), flowVersion: vi.fn(), stepOutput: vi.fn(), resolveStep: vi.fn() }, changes: () => () => {} }))
vi.mock("../../../engine", () => ({ engine }))

import { RunTrace } from "./run-trace"

afterEach(cleanup)

test("a broken run says so in words, with its facts and steps", async () => {
  engine.routines.runDetail.mockResolvedValue({
    run: { state: "done", outcome: "needs", summary: "The run failed: no network", startedAt: 1_000, endedAt: 3_000, cost: null, version: 2 },
    steps: [{ id: "s1", nodeId: "n1", state: "failed", startedAt: 1_000, endedAt: 2_000, attempt: 1, branch: null, output: "", full: false, error: "no network" }]
  })
  engine.routines.flowVersion.mockRejectedValue(new Error("gone"))
  vi.spyOn(console, "error").mockImplementation(() => {})
  render(<MemoryRouter initialEntries={["/routines/r1/runs/x"]}><Routes><Route path="/routines/:id/runs/:runId" element={<RunTrace />} /></Routes></MemoryRouter>)
  expect(await screen.findByText("Failed: no network")).toBeTruthy()
  expect(screen.getByText("v2")).toBeTruthy()
  expect(screen.getByText("n1")).toBeTruthy()
})
