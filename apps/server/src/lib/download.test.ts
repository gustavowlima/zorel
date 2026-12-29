import { expect, test } from "bun:test"
import { Effect } from "effect"
import { FetchHttpClient } from "effect/http"
import { fetchBytes } from "./download"

test("a download says how much arrived, up to the whole, and gives the same bytes", async () => {
  const body = new Uint8Array(300_000).map((_, i) => i % 251)
  using server = Bun.serve({ port: 0, fetch: (req) => new Response(body, new URL(req.url).pathname === "/ok" ? {} : { status: 404 }) })
  const shares: number[] = []
  const run = (path: string) => Effect.runPromise(fetchBytes(`http://127.0.0.1:${server.port}${path}`, "5 seconds", (s) => shares.push(s)).pipe(Effect.provide(FetchHttpClient.layer)))
  expect(await run("/ok")).toEqual(body)
  expect(shares.at(-1)).toBe(1)
  expect(shares).toEqual([...shares].sort((a, b) => a - b))
  await expect(run("/gone")).rejects.toThrow("HTTP 404")
})
