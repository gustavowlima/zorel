import { expect, test } from "bun:test"
import { createEngine, type Transport } from "../index"

const sent: { method: string; path: string; body?: unknown }[] = []
const fake = (answers: Record<string, unknown>): Transport => ({
  request: async (method, path, body) => {
    sent.push({ method, path, body })
    return answers[`${method} ${path}`] ?? []
  },
  rpc: async () => [],
  stream: () => () => {}
})

const task = { id: "t", chatId: "c", taskChatId: null, agentId: "a", byAgentId: "a2", title: "Revisar", detail: "O texto", closed: null, outcome: "blocked", projectId: null, chatTitle: "Zorel", createdAt: 1, updatedAt: 1, closedAt: null }

// One task the wire type rejects would empty the whole list: a hand-off by mention (no task chat, a blocked outcome, an
// extra `detail` key) must decode.
test("the open list decodes a task handed over by mention", async () => {
  const engine = createEngine(fake({ "GET /api/tasks?open=1": [task] }))
  const [got] = await engine.tasks.open()
  expect(got?.taskChatId).toBeNull()
  expect(got?.outcome).toBe("blocked")
  expect(got?.detail).toBe("O texto")
})

test("closing and reopening send the person's choice", async () => {
  const engine = createEngine(fake({ "PATCH /api/tasks/t%201": { ...task, closed: "done" } }))
  expect((await engine.tasks.close("t 1", "done")).closed).toBe("done")
  expect(sent.at(-1)).toEqual({ method: "PATCH", path: "/api/tasks/t%201", body: { closed: "done" } })
  await engine.tasks.close("t 1", null).catch(() => {})
  expect(sent.at(-1)?.body).toEqual({ closed: null })
})

test("deleting a task sends its id, escaped", async () => {
  await createEngine(fake({})).tasks.remove("t 1")
  expect(sent.at(-1)).toMatchObject({ method: "DELETE", path: "/api/tasks/t%201" })
})

test("a suggestion starts with an agent, optionally in a project", async () => {
  const engine = createEngine(fake({ "POST /api/suggestions/s1/start": { chatId: "c", taskId: "t" } }))
  expect(await engine.tasks.startSuggestion("s1", "a1")).toEqual({ chatId: "c", taskId: "t" })
  expect(sent.at(-1)?.body).toEqual({ agentId: "a1" })
  await engine.tasks.startSuggestion("s1", "a1", "p1")
  expect(sent.at(-1)?.body).toEqual({ agentId: "a1", projectId: "p1" })
})
