import { expect, test } from "bun:test"
import { createWebTransport, isStatusLine, type SocketLike } from "./web-transport"

test("isStatusLine: a bare HTTP status line is told apart from the engine's reason", () => {
  expect(isStatusLine("404 Not Found")).toBe(true)
  expect(isStatusLine("Engine is busy: try again")).toBe(false)
})

class FakeSocket implements SocketLike {
  static all: FakeSocket[] = []
  readyState = 0
  onopen: SocketLike["onopen"] = null
  onmessage: SocketLike["onmessage"] = null
  onclose: SocketLike["onclose"] = null
  sent: Array<Record<string, unknown>> = []
  constructor(readonly url: string) {
    FakeSocket.all.push(this)
  }
  send(data: string) {
    this.sent.push(JSON.parse(data))
  }
  close() {
    this.drop(1000)
  }
  open() {
    this.readyState = 1
    this.onopen?.({})
  }
  down(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) })
  }
  drop(code: number) {
    this.readyState = 3
    this.onclose?.({ code })
  }
  requests() {
    return this.sent.filter((f) => f._tag === "Request")
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

interface Seen {
  url: string
  init: RequestInit
}
function make(answer: (url: string) => Response = () => new Response("{}", { status: 200 }), more: Parameters<typeof createWebTransport>[0] = {}) {
  FakeSocket.all = []
  const seen: Seen[] = []
  const unauthorized: number[] = []
  const transport = createWebTransport({
    origin: "https://zorel.example",
    fetch: (async (url: string, init: RequestInit) => {
      seen.push({ url, init })
      return answer(url)
    }) as unknown as typeof fetch,
    socket: (url) => new FakeSocket(url),
    onUnauthorized: () => unauthorized.push(1),
    backoff: { first: 5, max: 20 },
    pingEvery: 60_000,
    ...more
  })
  return { transport, seen, unauthorized }
}

test("a GET sends the cookie and no CSRF header; a change sends the JSON body and the CSRF header", async () => {
  const { transport, seen } = make(() => new Response(JSON.stringify([1]), { status: 200 }))
  expect(await transport.request("GET", "/api/agents")).toEqual([1])
  await transport.request("POST", "/api/agents", { name: "Duda" })
  expect(seen[0]!.url).toBe("https://zorel.example/api/agents")
  expect(seen[0]!.init.credentials).toBe("same-origin")
  expect(seen[0]!.init.headers).toEqual({})
  expect(seen[1]!.init.headers).toEqual({ "content-type": "application/json", "x-zorel-csrf": "1" })
  expect(seen[1]!.init.body).toBe('{"name":"Duda"}')
})

test("an empty answer is null and a failure throws the engine's body as text", async () => {
  const { transport } = make((url) => (url.endsWith("/gone") ? new Response("", { status: 204 }) : new Response('{"error":"nope"}', { status: 400 })))
  expect(await transport.request("DELETE", "/api/gone")).toBeNull()
  await expect(transport.request("GET", "/api/x")).rejects.toThrow('{"error":"nope"}')
})

test("a 401 goes to the login page and fails the call", async () => {
  const { transport, unauthorized } = make(() => new Response("", { status: 401 }))
  await expect(transport.request("GET", "/api/agents")).rejects.toThrow("unauthorized")
  expect(unauthorized).toHaveLength(1)
})

test("a call goes over the socket and resolves with the exit's value; a failure carries the encoded error", async () => {
  const { transport } = make()
  const ok = transport.rpc("send", { text: "hi" })
  const ws = FakeSocket.all[0]!
  expect(ws.url).toBe("wss://zorel.example/rpc")
  expect(ws.sent).toEqual([]) // waits for the socket to open
  ws.open()
  expect(ws.requests()).toEqual([{ _tag: "Request", id: "1", tag: "send", payload: { text: "hi" }, headers: [] }])
  ws.down({ _tag: "Exit", requestId: "1", exit: { _tag: "Success", value: { turnId: "t" } } })
  expect(await ok).toEqual({ turnId: "t" })

  const bad = transport.rpc("interrupt")
  expect(ws.requests()[1]!.payload).toBeNull()
  ws.down([{ _tag: "Exit", requestId: 2, exit: { _tag: "Failure", cause: [{ _tag: "Fail", error: { _tag: "ChatNotFound" } }] } }])
  await expect(bad).rejects.toThrow('{"_tag":"ChatNotFound"}')
})

test("a stream's chunks reach the listener, each is acked, and stopping interrupts it", async () => {
  const { transport } = make()
  const items: unknown[] = []
  const stop = transport.stream("changes", undefined, (i) => items.push(i))
  const ws = FakeSocket.all[0]!
  ws.open()
  ws.down({ _tag: "Chunk", requestId: "1", values: [{ a: 1 }, { a: 2 }] })
  expect(items).toEqual([{ a: 1 }, { a: 2 }])
  expect(ws.sent.filter((f) => f._tag === "Ack")).toEqual([{ _tag: "Ack", requestId: "1" }])
  stop()
  expect(ws.sent.at(-1)).toEqual({ _tag: "Interrupt", requestId: "1" })
  ws.down({ _tag: "Chunk", requestId: "1", values: [{ a: 3 }] })
  expect(items).toHaveLength(2)
})

test("a stream stopped before the socket opens is never requested", () => {
  const { transport } = make()
  const stop = transport.stream("changes", undefined, () => {})
  stop()
  const ws = FakeSocket.all[0]!
  ws.open()
  expect(ws.sent).toEqual([])
})

test("a dropped socket fails calls in flight, reconnects with backoff and asks for live streams again", async () => {
  const { transport } = make()
  const items: unknown[] = []
  transport.stream("subscribeStatus", { chat: "c" }, (i) => items.push(i))
  const first = FakeSocket.all[0]!
  first.open()
  const call = transport.rpc("steer", null)
  first.drop(1006)
  await expect(call).rejects.toThrow("lost the connection")
  expect(FakeSocket.all).toHaveLength(1)
  await wait(30)
  const second = FakeSocket.all[1]!
  expect(second).toBeDefined()
  second.open()
  const asked = second.requests()
  expect(asked).toHaveLength(1)
  expect(asked[0]).toMatchObject({ tag: "subscribeStatus", payload: { chat: "c" } })
  second.down({ _tag: "Chunk", requestId: asked[0]!.id, values: ["snapshot"] })
  expect(items).toEqual(["snapshot"])
  transport.close()
})

test("a socket the engine closes with 4401 goes to the login page and does not reconnect", async () => {
  const { transport, unauthorized } = make()
  transport.stream("changes", undefined, () => {})
  const ws = FakeSocket.all[0]!
  ws.open()
  ws.drop(4401)
  await wait(30)
  expect(unauthorized).toHaveLength(1)
  expect(FakeSocket.all).toHaveLength(1)
})

test("a socket refused before it opens checks the session, so a 401 reaches the login page", async () => {
  const { transport, seen, unauthorized } = make(() => new Response("", { status: 401 }))
  transport.stream("changes", undefined, () => {})
  FakeSocket.all[0]!.drop(1006)
  await wait(10)
  expect(seen.map((s) => s.url)).toEqual(["https://zorel.example/api/web/session"])
  expect(unauthorized).toHaveLength(1)
  transport.close()
})

test("back in sight: a dropped socket reconnects without its wait, a dead one is replaced, a live one stays", async () => {
  let back = 0
  const { transport } = make(undefined, { backoff: { first: 60_000, max: 60_000 }, answerWithin: 10, onReconnect: () => void back++ })
  const got: unknown[] = []
  transport.stream("changes", null, (x) => got.push(x))
  FakeSocket.all[0]!.open()
  expect(back).toBe(0)
  FakeSocket.all[0]!.drop(1006)
  expect(FakeSocket.all).toHaveLength(1)
  transport.wake()
  expect(FakeSocket.all).toHaveLength(2)
  // Alive: it answers the ping.
  const live = FakeSocket.all[1]!
  live.open()
  transport.wake()
  expect(live.sent.at(-1)).toEqual({ _tag: "Ping" })
  live.down({ _tag: "Pong" })
  await wait(20)
  expect(FakeSocket.all).toHaveLength(2)
  // Frozen while the phone was away: it never answers.
  transport.wake()
  await wait(30)
  expect(FakeSocket.all).toHaveLength(3)
  const next = FakeSocket.all[2]!
  next.open()
  expect(back).toBe(2)
  expect(next.requests()).toHaveLength(1)
  next.down({ _tag: "Chunk", requestId: next.requests()[0]!.id, values: [7] })
  expect(got).toEqual([7])
  transport.close()
})
