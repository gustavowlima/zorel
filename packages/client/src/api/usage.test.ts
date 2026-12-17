import { expect, test } from "bun:test"
import { createEngine, EngineError, type Method, type Transport } from "../index"

type Call = { method: Method; path: string; body?: unknown }
const fake = (answer: (call: Call) => unknown) => {
  const calls: Call[] = []
  const transport: Transport = {
    request: async (method, path, body) => {
      const call = { method, path, body }
      calls.push(call)
      return answer(call)
    },
    rpc: async () => [],
    stream: () => () => {}
  }
  return { calls, engine: createEngine(transport) }
}

const row = { day: 1_794_528_000_000, projectId: null, agentId: "ana", model: "claude-cli/sonnet", accountId: null, turns: 3, inputTokens: 9000, outputTokens: 1000, cachedTokens: 0, durationMs: 6000, cost: null, billing: "subscription" }

test("the days decode, an unknown price stays null and never becomes zero", async () => {
  const { engine, calls } = fake(() => [row])
  const days = await engine.usage.days()
  expect(calls[0]).toMatchObject({ method: "GET", path: `/api/usage?offset=${-new Date().getTimezoneOffset()}` })
  expect(days[0]?.cost).toBeNull()
  expect(days[0]?.billing).toBe("subscription")
})

test("a day the contract does not know fails loudly", async () => {
  const { engine } = fake(() => [{ ...row, billing: "free" }])
  await expect(engine.usage.days()).rejects.toBeInstanceOf(EngineError)
})

test("the most expensive replies ask from a whole-millisecond start", async () => {
  const turn = { turnId: "t1", chatId: "c1", chatTitle: "Ideas", agentId: null, model: "claude-cli/sonnet", accountId: null, inputTokens: 1200, outputTokens: 300, cost: 0.5, billing: "api", at: 1 }
  const { engine, calls } = fake(() => [turn])
  const top = await engine.usage.top(1_794_528_000_000.9)
  expect(calls[0]?.path).toBe("/api/usage/top?since=1794528000000")
  expect(top[0]?.chatTitle).toBe("Ideas")
})

test("reading limits again is fresh for one account and the account comes back", async () => {
  const account = { id: "work", label: "Work", kind: "subscription", provider: "claude-cli", isDefault: true, installed: true, loggedIn: true, identity: null, loggingIn: false, limitedUntil: null, usage: { readAt: 5, windows: [{ id: "five_hour", usedPercent: 21, resetsAt: null }] }, createdAt: 0 }
  const { engine, calls } = fake(() => account)
  const read = await engine.usage.readLimits("work", true)
  expect(calls[0]).toMatchObject({ method: "POST", path: "/api/accounts/work/limits?fresh=1" })
  expect(read.usage?.windows[0]?.usedPercent).toBe(21)
  await engine.usage.readLimits("work")
  expect(calls[1]?.path).toBe("/api/accounts/work/limits")
})
