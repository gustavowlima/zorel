import { expect, test } from "bun:test"
import { createEngine, EngineError, type Transport } from "../index.ts"

const calls: Array<[string, string, unknown]> = []
const engineFor = (answer: (method: string, path: string) => unknown) => {
  const transport: Transport = {
    request: async (method, path, body) => {
      calls.push([method, path, body])
      return answer(method, path)
    },
    rpc: async () => [],
    stream: () => () => {}
  }
  return createEngine(transport)
}

const memory = { id: "m1", scope: "user", kind: "fact", title: "", text: "x", state: "active", origin: "manual", chatId: null, createdAt: 1, confirmedAt: 1 }

test("memories, the map and the pages are decoded with the contract's schemas", async () => {
  const engine = engineFor((_, path) => (path === "/api/memories" ? [memory] : path.startsWith("/api/memories/map") ? { points: [], links: [{ a: "a", b: "b", rel: "" }] } : []))
  expect((await engine.memory.list())[0]?.text).toBe("x")
  expect((await engine.memory.map("project:p 1")).links).toHaveLength(1)
  expect(calls.at(-1)?.[1]).toBe("/api/memories/map?scope=project%3Ap%201")
})

test("an answer the contract does not know fails loudly", async () => {
  const engine = engineFor(() => [{ nope: 1 }])
  await expect(engine.memory.list()).rejects.toBeInstanceOf(EngineError)
})

test("a change, a teach, a bridge and a version restore send what the engine expects", async () => {
  calls.length = 0
  const engine = engineFor((_, path) => (path.startsWith("/api/pages") ? { id: "p", scope: "user", title: "t", body: "", pinned: false, updatedAt: 1, createdAt: 1 } : memory))
  await engine.memory.update("m1", { essential: true })
  await engine.memory.teach("user", "Prefers small PRs")
  await engine.memory.connect("a", "b")
  await engine.memory.restorePage("p", 3)
  expect(calls).toEqual([
    ["PATCH", "/api/memories/m1", { essential: true }],
    ["POST", "/api/memories", { scope: "user", kind: "fact", title: "", text: "Prefers small PRs" }],
    ["POST", "/api/memories/map/links", { a: "a", b: "b" }],
    ["POST", "/api/pages/p/versions/3/restore", {}]
  ])
})

test("agents are read by the few fields a name needs", async () => {
  const engine = engineFor(() => [{ id: "a1", name: "Duda", archivedAt: null, instructions: "more fields", builtin: "installer" }])
  expect((await engine.memory.agents())[0]).toMatchObject({ name: "Duda", builtin: "installer" })
})
