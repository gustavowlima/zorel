import { expect, test } from "bun:test"
import { createClient, EngineError, type Transport } from "../client.ts"
import { routinesApi } from "./routines.ts"

const calls: Array<{ method: string; path: string; body?: unknown }> = []
const api = (answer: (path: string) => unknown) => {
  calls.length = 0
  const transport: Transport = {
    request: async (method, path, body) => {
      calls.push({ method, path, body })
      return answer(path)
    },
    rpc: async () => [],
    stream: () => () => {}
  }
  return routinesApi(createClient(transport))
}

const run = {
  id: "run1", routineId: "r1", trigger: "schedule", label: null, state: "done", outcome: "something", summary: "Found two",
  turnId: null, messageId: null, triageTokens: 0, cost: null, held: false, deliveredAt: null, deliveryNote: null,
  readAt: null, createdAt: 10, startedAt: null, endedAt: null
}

test("the week asks for a range and decodes runs and planned ones", async () => {
  const routines = api(() => ({ runs: [run], planned: [{ routineId: "r1", at: 99 }] }))
  const week = await routines.week(1000.7, 2000.2)
  expect(calls[0]?.path).toBe("/api/routine-runs?from=1000&to=2000")
  expect(week.runs[0]?.summary).toBe("Found two")
  expect(week.planned[0]?.at).toBe(99)
})

test("history pages by the last run's createdAt", async () => {
  const routines = api(() => [run])
  await routines.history("r1")
  await routines.history("r1", 10.9)
  expect(calls.map((c) => c.path)).toEqual(["/api/routines/r1/runs", "/api/routines/r1/runs?before=10"])
})

test("saving a flow sends the graph and the version it was made on", async () => {
  const routines = api(() => ({ version: 4 }))
  const graph = { nodes: [], edges: [] }
  expect(await routines.saveFlow("r1", graph, 3)).toEqual({ version: 4 })
  expect(calls[0]).toEqual({ method: "PUT", path: "/api/routines/r1/flow", body: { graph, baseVersion: 3 } })
})

test("a flow the engine refuses reaches the editor with its step and field", async () => {
  const transport: Transport = {
    request: async () => {
      throw new Error(JSON.stringify({ _tag: "FlowInvalid", message: "This field is required.", nodeId: "agent1", field: "prompt" }))
    },
    rpc: async () => [],
    stream: () => () => {}
  }
  const error = await routinesApi(createClient(transport)).saveFlow("r1", {}, null).catch((e: unknown) => e)
  expect(error).toBeInstanceOf(EngineError)
  expect((error as EngineError).body).toMatchObject({ _tag: "FlowInvalid", nodeId: "agent1", field: "prompt" })
})

test("a run's detail decodes its steps; a test of a trigger decodes its times", async () => {
  const step = { id: "s1", runId: "run1", nodeId: "agent1", attempt: 1, state: "done", branch: null, input: "", output: "ok", full: false, error: null, startedAt: 1, endedAt: 2 }
  const routines = api((path) => (path.endsWith("/test-trigger") ? { items: [], times: [5], note: null, first: false } : { run, steps: [step] }))
  expect((await routines.runDetail("r1", "run1")).steps[0]?.nodeId).toBe("agent1")
  expect((await routines.testTrigger("r1", { nodes: [], edges: [] })).times).toEqual([5])
})

test("the chats that wait are the open approvals' chats", async () => {
  const routines = routinesApi(
    createClient({
      request: async () => [],
      rpc: async () => [
        { id: "ap1", chatId: "c9", turnId: null, stepId: null, agentId: null, kind: "tool", tool: "x", summary: "", args: "{}", cwd: null, alwaysKey: null, createdAt: 1, expiresAt: 2 }
      ],
      stream: () => () => {}
    })
  )
  expect(await routines.waitingChats()).toEqual(["c9"])
})
