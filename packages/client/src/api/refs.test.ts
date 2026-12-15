import { expect, test } from "bun:test"
import { createEngine, type Transport } from "../index.ts"

const make = (answer: (method: string, path: string, body?: unknown) => unknown) => {
  const sent: Array<{ method: string; path: string; body?: unknown }> = []
  const transport: Transport = { request: async (method, path, body) => (sent.push({ method, path, body }), answer(method, path, body)), rpc: async () => [], stream: () => () => {} }
  return { sent, engine: createEngine(transport) }
}
const ref = { artifact: "a1", mode: "card" as const }

test("resolve posts the batch and decodes the answer with the contract", async () => {
  const { engine, sent } = make(() => ({ refs: [{ ref, state: "ok", title: "Plano", preview: { url: "/p", w: 1, h: 1 } }, { ref: { ...ref, artifact: "b" }, state: "denied" }] }))
  const out = await engine.refs.resolve([ref, { ...ref, artifact: "b" }])
  expect(out.map((r) => r.state)).toEqual(["ok", "denied"])
  expect(sent[0]).toMatchObject({ method: "POST", path: "/api/refs/resolve", body: { refs: [ref, { ...ref, artifact: "b" }] } })
})

test("an answer that breaks the contract is refused", async () => {
  const { engine } = make(() => ({ refs: [{ ref, state: "weird" }] }))
  await expect(engine.refs.resolve([ref])).rejects.toBeDefined()
})

test("usedIn reads the backlinks of one artifact", async () => {
  const { engine, sent } = make(() => [{ artifact: "x", title: "Spec", kind: "document" }])
  expect((await engine.refs.usedIn("a 1"))[0]?.title).toBe("Spec")
  expect(sent[0]?.path).toBe("/api/artifacts/a%201/used-in")
})
