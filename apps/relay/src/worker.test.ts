// The Workers relay, run for real in Miniflare (a Durable Object per server). The same scenarios the Bun relay had,
// plus the phone's socket. Limits are lowered through bindings so the cap tests stay fast.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Miniflare } from "miniflare"
import { b64u } from "./auth.ts"
import { decodeFrame, encodeFrame, Kind } from "./protocol.ts"

const enc = new TextEncoder()
let mf: Miniflare

beforeAll(async () => {
  const out = mkdtempSync(join(tmpdir(), "relay-worker-"))
  const built = await Bun.build({ entrypoints: [join(import.meta.dir, "worker.ts")], target: "browser", format: "esm", external: ["cloudflare:workers"], outdir: out })
  if (!built.success) throw new Error(built.logs.map(String).join("\n"))
  mf = new Miniflare({
    modules: true,
    modulesRoot: out,
    scriptPath: built.outputs[0]!.path,
    compatibilityDate: "2026-08-06",
    compatibilityFlags: ["nodejs_compat"],
    durableObjects: { ROOM: "Room" },
    bindings: { REQUEST_TIMEOUT_MS: "300", REQUEST_MAX_BODY: String(64 * 1024), PHONE_MAX_MESSAGE: String(64 * 1024) }
  })
})
afterAll(async () => {
  await mf?.dispose()
})

// A server's identity key and its fingerprint (the id the relay routes by), as devices.ts makes them.
async function identity() {
  const kp = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", kp.publicKey))
  const jwk = await crypto.subtle.exportKey("jwk", kp.publicKey)
  return { kp, jwk, id: b64u(await crypto.subtle.digest("SHA-256", spki)) }
}

// Messages from a socket, in order, awaitable one at a time; close codes are recorded too.
// biome-ignore lint/suspicious/noExplicitAny: Miniflare's socket type is not the DOM one
function inbox(ws: any) {
  const queue: Array<string | Uint8Array> = []
  const waiting: Array<(m: string | Uint8Array) => void> = []
  const closes: Array<{ code: number; reason: string }> = []
  ws.addEventListener("message", (e: { data: unknown }) => {
    const m = e.data instanceof ArrayBuffer ? new Uint8Array(e.data) : (e.data as string)
    const w = waiting.shift()
    if (w) w(m)
    else queue.push(m)
  })
  ws.addEventListener("close", (e: { code: number; reason: string }) => closes.push({ code: e.code, reason: e.reason }))
  return {
    next: () => (queue.length ? Promise.resolve(queue.shift()!) : new Promise<string | Uint8Array>((r) => waiting.push(r))),
    closes
  }
}

const nextFrame = async (box: ReturnType<typeof inbox>) => {
  const m = await box.next()
  if (typeof m === "string") throw new Error(`expected a frame, got text: ${m}`)
  return decodeFrame(m)!
}

// A server connects, and signs the nonce it was sent (or signs something else, when `sign` is given).
async function connectServer(id: string, keys: Awaited<ReturnType<typeof identity>>, sign?: (nonce: string) => Promise<string>) {
  const res = await mf.dispatchFetch(`http://relay.test/register/${id}`, { headers: { Upgrade: "websocket" } })
  const ws = res.webSocket!
  ws.accept()
  const box = inbox(ws)
  const hello = JSON.parse(String(await box.next())) as { nonce: string }
  const sig = sign ? await sign(hello.nonce) : b64u(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.kp.privateKey, enc.encode(hello.nonce)))
  ws.send(JSON.stringify({ t: "auth", jwk: keys.jwk, sig }))
  return { ws, box }
}

// A phone's request, answered by the server's `answer` (or left unanswered when it returns undefined).
const phoneRequest = (id: string, body: string | Uint8Array = "hello") => mf.dispatchFetch(`http://relay.test/s/${id}/msg`, { method: "POST", body })

describe("the Workers relay", () => {
  test("a server that signs the nonce is registered under its fingerprint", async () => {
    const keys = await identity()
    const { box } = await connectServer(keys.id, keys)
    expect(JSON.parse(String(await box.next()))).toEqual({ t: "ok", id: keys.id })
  })

  test("a connection that can't sign the nonce is closed", async () => {
    const keys = await identity()
    const other = await identity()
    const { box } = await connectServer(keys.id, keys, (nonce) =>
      crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, other.kp.privateKey, enc.encode(nonce)).then((s) => b64u(s))
    )
    await new Promise((r) => setTimeout(r, 50))
    expect(box.closes[0]?.code).toBe(4401)
  })

  test("a phone's request reaches the server and its answer comes back", async () => {
    const keys = await identity()
    const { ws, box } = await connectServer(keys.id, keys)
    await box.next()
    const pending = phoneRequest(keys.id, "ping")
    const frame = await nextFrame(box)
    expect(frame.kind).toBe(Kind.REQUEST)
    expect(new TextDecoder().decode(frame.payload)).toBe("ping")
    ws.send(encodeFrame(frame.id, Kind.RESPONSE, enc.encode("pong")))
    const res = await pending
    expect(res.status).toBe(200)
    expect(await res.text()).toBe("pong")
  })

  test("a server that isn't connected gives 503", async () => {
    const keys = await identity()
    expect((await phoneRequest(keys.id)).status).toBe(503)
  })

  test("a server that doesn't answer in time gives 504", async () => {
    const keys = await identity()
    const { box } = await connectServer(keys.id, keys)
    await box.next()
    const pending = phoneRequest(keys.id)
    await nextFrame(box)
    expect((await pending).status).toBe(504)
  })

  test("a request body over the cap gives 413", async () => {
    const keys = await identity()
    const { box } = await connectServer(keys.id, keys)
    await box.next()
    const res = await phoneRequest(keys.id, new Uint8Array(70 * 1024))
    expect(res.status).toBe(413)
  })

  test("a server that leaves while a request waits gives that request a 503", async () => {
    const keys = await identity()
    const { ws, box } = await connectServer(keys.id, keys)
    await box.next()
    const pending = phoneRequest(keys.id)
    await nextFrame(box)
    ws.close(1000, "bye")
    expect((await pending).status).toBe(503)
  })

  test("a second connection under the same key replaces the first", async () => {
    const keys = await identity()
    const first = await connectServer(keys.id, keys)
    await first.box.next()
    const second = await connectServer(keys.id, keys)
    expect(JSON.parse(String(await second.box.next()))).toEqual({ t: "ok", id: keys.id })
    await new Promise((r) => setTimeout(r, 50))
    expect(first.box.closes[0]?.code).toBe(4000)
  })

  test("a phone socket: its messages reach the server, and the server's reach the phone; closing tells the server", async () => {
    const keys = await identity()
    const { ws, box } = await connectServer(keys.id, keys)
    await box.next()
    const res = await mf.dispatchFetch(`http://relay.test/s/${keys.id}/ws`, { headers: { Upgrade: "websocket" } })
    const phone = res.webSocket!
    phone.accept()
    const phoneBox = inbox(phone)
    const opened = await nextFrame(box)
    expect(opened.kind).toBe(Kind.OPEN)
    phone.send(Uint8Array.from(enc.encode("from phone")))
    const up = await nextFrame(box)
    expect(up.kind).toBe(Kind.UP)
    expect(new TextDecoder().decode(up.payload)).toBe("from phone")
    ws.send(encodeFrame(opened.id, Kind.DOWN, enc.encode("from server")))
    expect(new TextDecoder().decode(await phoneBox.next() as Uint8Array)).toBe("from server")
    phone.close(1000, "done")
    const closed = await nextFrame(box)
    expect(closed.kind).toBe(Kind.CLOSE)
  })

  test("a phone socket message over the cap closes the socket", async () => {
    const keys = await identity()
    const { box } = await connectServer(keys.id, keys)
    await box.next()
    const res = await mf.dispatchFetch(`http://relay.test/s/${keys.id}/ws`, { headers: { Upgrade: "websocket" } })
    const phone = res.webSocket!
    phone.accept()
    const phoneBox = inbox(phone)
    await nextFrame(box)
    phone.send(new Uint8Array(70 * 1024))
    await new Promise((r) => setTimeout(r, 100))
    expect(phoneBox.closes[0]?.code).toBe(1009)
  })

  test("an unknown path is 404 and a server id that isn't a fingerprint is 404", async () => {
    expect((await mf.dispatchFetch("http://relay.test/nothing")).status).toBe(404)
    expect((await mf.dispatchFetch("http://relay.test/s/short/msg", { method: "POST", body: "x" })).status).toBe(404)
  })
})
