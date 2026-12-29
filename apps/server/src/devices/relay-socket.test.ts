import { describe, expect, test } from "bun:test"
import { p256 } from "@noble/curves/nist.js"
import { SocketKind, decodeSocket, encodeSocket } from "@zorel/contracts/relay-http"
import { startClaim, startHandshake } from "@zorel/contracts/seal"
import { Effect } from "effect"
import { startRelay } from "../../../relay/src/test-relay"
import { held } from "#server/fixtures/held"
import { type BridgeKeys, connectRelay, createBridge, withoutControl } from "./relay-bridge"

const enc = new TextEncoder()
const dec = new TextDecoder()
const b64u = (bytes: ArrayBuffer | Uint8Array) => Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString("base64url")

// The server's local side: a WebSocket that echoes what it gets, as /rpc or a terminal would answer.
// It also answers "headers?" with the headers its upgrade carried, so a test can see what reached it.
function echoServer() {
  return Bun.serve<{ h: string }>({
    port: 0,
    fetch: (req, srv) => (srv.upgrade(req, { data: { h: `${req.headers.get("x-probe")}|${req.headers.get("x-zorel-token")}` } }) ? undefined : new Response("no", { status: 400 })),
    websocket: {
      message(ws, message) {
        ws.send(message === "headers?" ? ws.data.h : `echo:${message}`)
      }
    }
  })
}

// The relay, the server connected to it, and a paired phone's session. Everything closes in `stop`.
async function rig(localHeaders: Record<string, string> = {}, signature: "absent" | "valid" | "invalid" = "absent") {
  const serverSecret = p256.utils.randomSecretKey()
  const deviceSecret = p256.utils.randomSecretKey()
  const serverKey = p256.getPublicKey(serverSecret, false)
  const jwk = { kty: "EC", crv: "P-256", x: b64u(serverKey.slice(1, 33)), y: b64u(serverKey.slice(33, 65)) }
  const imported = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"])
  const serverId = b64u(await crypto.subtle.digest("SHA-256", await crypto.subtle.exportKey("spki", imported)))
  const echo = echoServer()
  const relay = await startRelay()
  const port = new URL(relay.url).port
  const link = await held(connectRelay(
    `ws://127.0.0.1:${port}`,
    {
      serverId,
      publicPoint: serverKey,
      publicJwk: jwk,
      sign: async (text) => p256.sign(enc.encode(text), serverSecret),
      deviceKeyOf: (id) => (id === "phone-1" ? p256.getPublicKey(deviceSecret, false) : undefined),
      claim: () => false,
      signature: () => Effect.succeed(signature),
      serve: () => Effect.succeed(new Response("unused")),
      local: { base: `ws://127.0.0.1:${echo.port}`, headers: () => localHeaders }
    }
  ))
  // Until the server has signed in, the relay answers 503 to a phone.
  const url = `http://127.0.0.1:${port}/s/${serverId}/msg`
  const hs = startHandshake({ deviceId: "phone-1", deviceSecret, serverId })
  let up = await fetch(url, { method: "POST", body: new Uint8Array(hs.bytes) })
  for (let i = 0; i < 60 && up.status === 503; i++) {
    await Bun.sleep(50)
    up = await fetch(url, { method: "POST", body: new Uint8Array(hs.bytes) })
  }
  const channel = hs.finish(new Uint8Array(await up.arrayBuffer()))
  if (!channel) throw new Error("the session should have opened")
  return {
    channel,
    socketUrl: `ws://127.0.0.1:${port}/s/${serverId}/ws`,
    async stop() {
      await link.stop()
      await relay.dispose()
      echo.stop(true)
    }
  }
}

// The phone's socket: what it sends, and what comes back, in order.
function phoneSocket(url: string) {
  const ws = new WebSocket(url)
  ws.binaryType = "arraybuffer"
  const items: ArrayBuffer[] = []
  let wake: (() => void) | undefined
  ws.addEventListener("message", (e) => {
    items.push(e.data as ArrayBuffer)
    wake?.()
    wake = undefined
  })
  return {
    send: (bytes: Uint8Array) => ws.send(new Uint8Array(bytes)),
    close: () => ws.close(),
    opened: new Promise<void>((resolve) => ws.addEventListener("open", () => resolve())),
    closed: new Promise<CloseEvent>((resolve) => ws.addEventListener("close", resolve)),
    async next(): Promise<Uint8Array> {
      while (items.length === 0) await new Promise<void>((resolve) => (wake = resolve))
      return new Uint8Array(items.shift()!)
    }
  }
}

describe("the browser's control on an unsigned socket", () => {
  test("a state message says the phone may not drive; other messages pass unchanged", () => {
    expect(JSON.parse(withoutControl('{"t":"state","mayControl":true,"tabs":[]}'))).toEqual({ t: "state", mayControl: false, tabs: [] })
    expect(withoutControl('{"t":"previews","previews":[]}')).toBe('{"t":"previews","previews":[]}')
    expect(withoutControl("not json")).toBe("not json")
  })
})

describe("signatures on sockets", () => {
  test("a browser socket opened without a signature only watches: the phone's frames don't reach it", async () => {
    const r = await rig({}, "absent")
    try {
      const phone = phoneSocket(r.socketUrl)
      await phone.opened
      phone.send(r.channel.seal(encodeSocket(SocketKind.OPEN, enc.encode(JSON.stringify({ path: "/api/browser?chat=c1" })))))
      phone.send(r.channel.seal(encodeSocket(SocketKind.TEXT, enc.encode("take"))))
      expect(await Promise.race([phone.next().then(() => "answered"), Bun.sleep(400).then(() => "silence")])).toBe("silence")
      phone.close()
    } finally {
      await r.stop()
    }
  })

  test("a browser socket opened signed drives: its frames reach the browser", async () => {
    const r = await rig({}, "valid")
    try {
      const phone = phoneSocket(r.socketUrl)
      await phone.opened
      phone.send(r.channel.seal(encodeSocket(SocketKind.OPEN, enc.encode(JSON.stringify({ path: "/api/browser?chat=c1" })))))
      phone.send(r.channel.seal(encodeSocket(SocketKind.TEXT, enc.encode("hi"))))
      expect(dec.decode(decodeSocket(r.channel.open(await phone.next())!)!.payload)).toBe("echo:hi")
      phone.close()
    } finally {
      await r.stop()
    }
  })

  test("an unsigned socket that calls the decide RPC is closed", async () => {
    const r = await rig({}, "absent")
    try {
      const phone = phoneSocket(r.socketUrl)
      await phone.opened
      phone.send(r.channel.seal(encodeSocket(SocketKind.OPEN, enc.encode(JSON.stringify({ path: "/rpc" })))))
      phone.send(r.channel.seal(encodeSocket(SocketKind.TEXT, enc.encode(JSON.stringify({ _tag: "Request", id: "1", tag: "decide", payload: {} })))))
      expect((await phone.closed).code).toBe(1000)
    } finally {
      await r.stop()
    }
  })

  test("a socket whose signature doesn't check out is closed when it opens", async () => {
    const r = await rig({}, "invalid")
    try {
      const phone = phoneSocket(r.socketUrl)
      await phone.opened
      phone.send(r.channel.seal(encodeSocket(SocketKind.OPEN, enc.encode(JSON.stringify({ path: "/rpc" })))))
      expect((await phone.closed).code).toBe(1000)
    } finally {
      await r.stop()
    }
  })
})

describe("sockets through the relay", () => {
  test("the phone's headers reach the server's socket, but the session secret is the server's own", async () => {
    const r = await rig({ "x-zorel-token": "server-secret" }, "valid")
    try {
      const phone = phoneSocket(r.socketUrl)
      await phone.opened
      const headers = { "x-probe": "from-phone", "x-zorel-token": "phone-tries" }
      phone.send(r.channel.seal(encodeSocket(SocketKind.OPEN, enc.encode(JSON.stringify({ path: "/rpc", headers })))))
      phone.send(r.channel.seal(encodeSocket(SocketKind.TEXT, enc.encode("headers?"))))
      expect(dec.decode(decodeSocket(r.channel.open(await phone.next())!)!.payload)).toBe("from-phone|server-secret")
      phone.close()
    } finally {
      await r.stop()
    }
  })

  test("a phone's socket reaches the server's socket, and each message comes back sealed, in order", async () => {
    const r = await rig({}, "valid")
    try {
      const phone = phoneSocket(r.socketUrl)
      await phone.opened
      phone.send(r.channel.seal(encodeSocket(SocketKind.OPEN, enc.encode(JSON.stringify({ path: "/rpc" })))))
      phone.send(r.channel.seal(encodeSocket(SocketKind.TEXT, enc.encode("hi"))))
      phone.send(r.channel.seal(encodeSocket(SocketKind.TEXT, enc.encode("again"))))
      const first = decodeSocket(r.channel.open(await phone.next())!)
      const second = decodeSocket(r.channel.open(await phone.next())!)
      expect([first?.kind, dec.decode(first!.payload)]).toEqual([SocketKind.TEXT, "echo:hi"])
      expect([second?.kind, dec.decode(second!.payload)]).toEqual([SocketKind.TEXT, "echo:again"])
      phone.close()
    } finally {
      await r.stop()
    }
  })

  test("a socket whose first message is not sealed under a session is closed", async () => {
    const r = await rig()
    try {
      const phone = phoneSocket(r.socketUrl)
      await phone.opened
      phone.send(enc.encode("not sealed at all, and not a session"))
      expect((await phone.closed).code).toBe(1000)
    } finally {
      await r.stop()
    }
  })

  test("a socket asking for a path off this server is closed", async () => {
    const r = await rig()
    try {
      const phone = phoneSocket(r.socketUrl)
      await phone.opened
      phone.send(r.channel.seal(encodeSocket(SocketKind.OPEN, enc.encode(JSON.stringify({ path: "//evil.example/steal" })))))
      expect((await phone.closed).code).toBe(1000)
    } finally {
      await r.stop()
    }
  })
})

// The bridge itself, without the relay in between: what a socket is refused, and what ends one already open.
describe("who may open a socket", () => {
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 100 && !ok(); i++) await Bun.sleep(10)
    expect(ok()).toBe(true)
  }
  async function bench(signature: "absent" | "valid" = "absent") {
    const serverSecret = p256.utils.randomSecretKey()
    const deviceSecret = p256.utils.randomSecretKey()
    const serverKey = p256.getPublicKey(serverSecret, false)
    const jwk = { kty: "EC", crv: "P-256", x: b64u(serverKey.slice(1, 33)), y: b64u(serverKey.slice(33, 65)) }
    const imported = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"])
    const serverId = b64u(await crypto.subtle.digest("SHA-256", await crypto.subtle.exportKey("spki", imported)))
    const paired = new Set(["phone-1"])
    const opened: string[] = []
    const echo = Bun.serve({ port: 0, fetch: (req, srv) => {
      opened.push(new URL(req.url).pathname)
      return srv.upgrade(req) ? undefined : new Response("no", { status: 400 })
    }, websocket: { message: (ws, m) => void ws.send(m) } })
    const keys: BridgeKeys = {
      serverId, publicPoint: serverKey, publicJwk: jwk,
      sign: async (text) => p256.sign(enc.encode(text), serverSecret),
      deviceKeyOf: (id) => (paired.has(id) ? p256.getPublicKey(deviceSecret, false) : undefined),
      claim: () => false, signature: () => Effect.succeed(signature), serve: () => Effect.succeed(new Response("unused")),
      local: { base: `ws://127.0.0.1:${echo.port}`, headers: () => ({}) }
    }
    const { value: bridge, stop } = await held(createBridge(keys))
    const session = async (hs: ReturnType<typeof startHandshake>) => hs.finish(await Effect.runPromise(bridge.answer(hs.bytes)))!
    let n = 0
    const open = (channel: NonNullable<ReturnType<ReturnType<typeof startHandshake>["finish"]>>, path: string) => {
      const key = String(n++)
      const state = { closed: false, key, send: (kind: number, text: string) => bridge.socketUp(key, channel.seal(encodeSocket(kind, enc.encode(text)))) }
      bridge.openSocket(key, () => {}, () => {
        state.closed = true
      })
      bridge.socketUp(key, channel.seal(encodeSocket(SocketKind.OPEN, enc.encode(JSON.stringify({ path })))))
      return state
    }
    return { bridge, opened, open, paired, hello: () => session(startHandshake({ deviceId: "phone-1", deviceSecret, serverId })), claim: () => session(startClaim({ deviceId: "phone-1", deviceSecret: p256.utils.randomSecretKey(), serverId })), stop: async () => {
      await stop()
      await echo.stop(true)
    } }
  }

  test("a phone that only claims, its code unchecked, opens nothing", async () => {
    const b = await bench("valid")
    const channel = await b.claim()
    for (const path of ["/rpc", "/api/terminals?chat=c1", "/api/browser?chat=c1"]) {
      const s = b.open(channel, path)
      await until(() => s.closed)
    }
    expect(b.opened).toEqual([])
    await b.stop()
  })

  test("a terminal opens only signed, however its path is written; a path outside the three never does", async () => {
    const b = await bench("absent")
    const channel = await b.hello()
    for (const path of ["/api/terminals?chat=c1", "/API/Terminals?chat=c1", "/api//terminals/?chat=c1", "/api/live/a1", "/api/audit"]) {
      const s = b.open(channel, path)
      await until(() => s.closed)
    }
    expect(b.opened).toEqual([])
    await b.stop()
    const signed = await bench("valid")
    signed.open(await signed.hello(), "/api/terminals?chat=c1")
    await until(() => signed.opened.includes("/api/terminals"))
    await signed.stop()
  })

  test("an unsigned decide ends the socket in any shape: binary, in an array, unreadable", async () => {
    const decide = { _tag: "Request", id: "1", tag: "decide", payload: {} }
    const b = await bench("absent")
    const channel = await b.hello()
    for (const [kind, text] of [[SocketKind.BINARY, JSON.stringify(decide)], [SocketKind.TEXT, JSON.stringify([{ tag: "status" }, decide])], [SocketKind.TEXT, `${JSON.stringify(decide)}\n{}`]] as const) {
      const s = b.open(channel, "/rpc")
      s.send(kind, text)
      await until(() => s.closed)
    }
    await b.stop()
  })

  test("a phone taken back loses what it has open and can't open more", async () => {
    const b = await bench("valid")
    const channel = await b.hello()
    const s = b.open(channel, "/rpc")
    await until(() => b.opened.length === 1)
    b.paired.delete("phone-1")
    b.bridge.forgetDevice("phone-1")
    expect(s.closed).toBe(true)
    const again = b.open(channel, "/rpc")
    await until(() => again.closed)
    expect(b.opened.length).toBe(1)
    await b.stop()
  })
})
