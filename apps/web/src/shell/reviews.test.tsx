import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import { ShellProvider, useShell } from "./store"
import { task } from "./test-support"

const openTasks = vi.hoisted(() => vi.fn())
vi.mock("../engine", () => {
  const empty = async () => []
  return { engine: {
    changes: () => () => {},
    agents: { list: empty },
    workspaces: { chats: empty, projects: empty, teams: empty, models: empty, watchStatuses: () => () => {} },
    approvals: { open: empty, openTasks, uncertainSteps: async () => [{ routineId: "r", runId: "run", stepId: "step", nodeId: "node", at: 1 }] }
  } }
})

afterEach(cleanup)

function Probe() {
  const shell = useShell()
  return <><output>{shell.pending}</output>{shell.retryReviews && <button type="button" onClick={shell.retryReviews}>Retry</button>}</>
}

test("a failed task list leaves the check visible until a retry restores the complete count", async () => {
  openTasks.mockRejectedValueOnce(new Error("offline")).mockResolvedValue([task("finished")])
  render(<ShellProvider><Probe /></ShellProvider>)
  const retry = await screen.findByRole("button")
  expect(screen.getByRole("status").textContent).toBe("1")
  fireEvent.click(retry)
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("2"))
  expect(screen.queryByRole("button")).toBeNull()
})
