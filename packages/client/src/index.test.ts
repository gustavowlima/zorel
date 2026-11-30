import { expect, test } from "bun:test"
import { Id } from "@zorel/contracts"
import { Schema } from "effect"
import { readFileSync } from "node:fs"
import { createClient, EngineError, RPC_TAGS, type Transport } from "./client.ts"

// The contract's own `Id`, in a small shape: the mechanics are tested here, the full schemas by the server's tests.
const Item = Schema.Struct({ id: Id, name: Schema.String })
const agent = { id: "a1", name: "Duda" }

const fake = (over: Partial<Transport> = {}): Transport => ({
  request: async () => [],
  rpc: async () => [],
  stream: () => () => {},
  ...over
})

test("the RPC tags are the contract's ZorelRpc group", () => {
  const events = readFileSync(new URL("../../contracts/src/events.ts", import.meta.url), "utf8")
  const declared = [...events.matchAll(/Rpc\.make\("(\w+)"/g)].map((m) => m[1])
  expect(declared).toEqual([...RPC_TAGS])
})

test("an answer is decoded with the contract's schema", async () => {
  const client = createClient(fake({ request: async (method, path) => (method === "GET" && path === "/api/agents" ? [agent] : []) }))
  const agents = await client.get("/api/agents", Schema.Array(Item))
  expect(agents[0]?.name).toBe("Duda")
})

test("an answer the contract does not know fails loudly, as an EngineError", async () => {
  const client = createClient(fake({ request: async () => [{ nope: 1 }] }))
  await expect(client.get("/api/agents", Schema.Array(Item))).rejects.toBeInstanceOf(EngineError)
})

test("the engine's JSON failure body reaches the screen", async () => {
  const client = createClient(
    fake({
      request: async () => {
        throw new Error(JSON.stringify({ _tag: "NotFound" }))
      }
    })
  )
  const error = await client.get("/api/agents", Schema.Array(Item)).catch((e: unknown) => e)
  expect(error).toBeInstanceOf(EngineError)
  expect((error as EngineError).body).toEqual({ _tag: "NotFound" })
})

test("a stream decodes its items, reports one it cannot read and goes on, and stops when told", () => {
  let push: (item: unknown) => void = () => {}
  let stopped = false
  const client = createClient(
    fake({
      stream: (_tag, _payload, onItem) => {
        push = onItem
        return () => {
          stopped = true
        }
      }
    })
  )
  const seen: string[] = []
  const errors: unknown[] = []
  const stop = client.stream("subscribeChat", { chatId: "c1" }, Item, (a) => seen.push(a.name), (e) => errors.push(e))
  push(agent)
  push({ nope: 1 })
  push({ ...agent, name: "Probe" })
  expect(seen).toEqual(["Duda", "Probe"])
  expect(errors.length).toBe(1)
  stop()
  expect(stopped).toBe(true)
})

test("an optional field the engine sends as null reads as absent (Effect's JSON turns undefined into null)", async () => {
  const Optional = Schema.Struct({ id: Id, name: Schema.optional(Schema.String) })
  const client = createClient(fake({ request: async () => [{ id: "a", name: null }, { id: "b", name: "Opus" }] }))
  const rows = await client.get("/api/models", Schema.Array(Optional))
  expect(rows.map((r) => r.name)).toEqual([undefined, "Opus"])
})
