// The gateway's SSE body: pings while the call waits, then the event, then it ends (and frees the MCP server).
import { expect, test } from "bun:test"
import { Effect } from "effect"
import { withPings } from "./tools.ts"

test("a slow tool result keeps the response alive with pings until it arrives", async () => {
  let push: (s: string) => void = () => {}
  let close: () => void = () => {}
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      push = (s) => c.enqueue(new TextEncoder().encode(s))
      close = () => c.close()
    }
  })
  let ended = false
  const out = withPings(body, Effect.sync(() => { ended = true }), 20)
  setTimeout(() => {
    push('event: message\ndata: {"ok":true}\n\n')
    close()
  }, 75)
  const text = await new Response(out).text()
  expect(text.split(": ping").length - 1).toBeGreaterThanOrEqual(2)
  expect(text).toContain('data: {"ok":true}')
  expect(ended).toBe(true)
})

test("a body that breaks or that the engine stops reading ends the pings and frees the MCP server", async () => {
  let ended = 0
  const onEnd = Effect.sync(() => void ended++)
  const broken = new ReadableStream<Uint8Array>({ start: (c) => c.error(new Error("cut")) })
  await expect(new Response(withPings(broken, onEnd, 5)).text()).rejects.toThrow("cut")
  expect(ended).toBe(1)
  let cancelled = false
  const open = new ReadableStream<Uint8Array>({ cancel: () => { cancelled = true } })
  const reader = withPings(open, onEnd, 5).getReader()
  expect(new TextDecoder().decode((await reader.read()).value)).toBe(": ping\n\n")
  await reader.cancel()
  expect([ended, cancelled]).toEqual([2, true])
})
