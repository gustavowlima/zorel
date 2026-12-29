import { expect, test } from "bun:test"
import { serverReady } from "./server-ready"

test("a server whose app isn't in place yet (503), or whose route isn't (404), isn't ready", async () => {
  const answers = [503, 503, 503, 404, 404]
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("", { status: answers.shift() ?? 200 }) })
  try {
    await serverReady(`http://127.0.0.1:${server.port}`, { paths: ["/api/x"] })
    expect(answers).toEqual([])
  } finally {
    await server.stop(true)
  }
})
