import { beforeEach, expect, test, vi } from "vitest"

const calls: Array<[string, unknown]> = []
vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    onmessage: (item: unknown) => void = () => {}
  },
  invoke: vi.fn(async (command: string, args: unknown) => {
    calls.push([command, args])
    return command === "engine_stream" ? 7 : { ok: true }
  })
}))

import { platformTransport } from "./platform-transport"

beforeEach(() => {
  calls.length = 0
})

test("a request goes to the Rust process with its method, path and body", async () => {
  await platformTransport.request("POST", "/api/agents", { name: "Duda" })
  expect(calls).toEqual([["engine_request", { method: "POST", path: "/api/agents", body: { name: "Duda" } }]])
})

test("a stream opened and then stopped tells the Rust process to stop it, once it has an id", async () => {
  const stop = platformTransport.stream("changes", undefined, () => {})
  await Promise.resolve()
  await Promise.resolve()
  stop()
  expect(calls.map(([command]) => command)).toEqual(["engine_stream", "engine_stop"])
  expect(calls[1]).toEqual(["engine_stop", { id: 7 }])
})

test("a stream stopped before it is open is stopped as soon as it opens", async () => {
  const stop = platformTransport.stream("changes", undefined, () => {})
  stop()
  await Promise.resolve()
  await Promise.resolve()
  expect(calls.map(([command]) => command)).toEqual(["engine_stream", "engine_stop"])
})
