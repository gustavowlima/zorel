import { describe, expect, test } from "bun:test"
import { p256 } from "@noble/curves/nist.js"
import { SocketKind, decodeRequest, decodeSocket, encodeResponse, encodeSocket } from "@zorel/contracts/relay-http"
import { type Channel, acceptClaim, acceptHandshake, fingerprintOfPoint } from "@zorel/contracts/seal"
import { Base64Url } from "effect/encoding"
import type { Device } from "./pairing.ts"
import { PairingError, serverOrigin } from "./pairing.ts"
import { claimThroughRelay, pushBlocker, relayBaseOf, relayCall, relayFetch, relayHello, relayPicture, relaySocket } from "./relay.ts"

const enc = new TextEncoder()
const dec = new TextDecoder()
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")

// A desktop on the far side of the relay: its identity, its paired phones and its sessions, sealed as the server's
// bridge seals them. Its answers come back through fetch, the way the relay would carry them.
function desktop(claimCode = "GOOD-CODE") {
  const serverSecret = p256.utils.randomSecretKey()
  const publicPoint = p256.getPublicKey(serverSecret, false)
  const serverId = fingerprintOfPoint(publicPoint)
  const paired = new Map<string, Uint8Array>()
  const sessions = new Map<string, Channel>()
  const claims = new Map<string, { deviceId: string; publicKey: Uint8Array }>()
  const counts = { hellos: 0 }
  let online = true
  const keys = { serverId, publicPoint, sign: async (text: string) => p256.sign(enc.encode(text), serverSecret), deviceKeyOf: (id: string) => paired.get(id) }

  const fetchRaw = async (_url: string, init: { method: string; body: Uint8Array }) => {
    if (!online) return new Response(null, { status: 503 })
    const body = init.body
    if (body[0] === 1) {
      counts.hellos++
      const hs = await acceptHandshake(body, keys)
      if (!hs) return new Response(new Uint8Array())
      sessions.set(hs.channel.id, hs.channel)
      return new Response(hs.reply)
    }
    if (body[0] === 4) {
      const claim = await acceptClaim(body, keys)
      if (!claim) return new Response(new Uint8Array())
      sessions.set(claim.channel.id, claim.channel)
      claims.set(claim.channel.id, { deviceId: claim.deviceId, publicKey: claim.publicKey })
      return new Response(claim.reply)
    }
    if (body[0] !== 3) return new Response(new Uint8Array())
    const id = hex(body.subarray(1, 17))
    const channel = sessions.get(id)
    const request = channel?.open(body)
    const req = request ? decodeRequest(request) : undefined
    if (!channel || !req) return new Response(new Uint8Array())
    const claim = claims.get(id)
    if (claim) {
      sessions.delete(id)
      claims.delete(id)
      const code = (JSON.parse(dec.decode(req.body)) as { code?: string }).code
      if (req.path !== "/relay/claim" || code !== claimCode) return new Response(new Uint8Array())
      paired.set(claim.deviceId, claim.publicKey)
      return new Response(channel.seal(encodeResponse({ status: 201, headers: {}, body: new Uint8Array() })))
    }
    const answer = JSON.stringify({ method: req.method, path: req.path })
    return new Response(channel.seal(encodeResponse({ status: 200, headers: { "content-type": "application/json" }, body: enc.encode(answer) })))
  }

  // The desktop's end of a socket: a sealed OPEN names the path, and a sealed text is answered with an echo.
  const opened: string[] = []
  const openedHeaders: Record<string, string>[] = []
  const socketFrame = (bytes: Uint8Array): Uint8Array[] => {
    const channel = sessions.get(hex(bytes.subarray(1, 17)))
    const plain = channel?.open(bytes)
    const message = plain ? decodeSocket(plain) : undefined
    if (!channel || !message) return []
    if (message.kind === SocketKind.OPEN) {
      const open = JSON.parse(dec.decode(message.payload)) as { path: string; headers?: Record<string, string> }
      opened.push(open.path)
      openedHeaders.push(open.headers ?? {})
      return []
    }
    if (message.kind === SocketKind.TEXT) return [channel.seal(encodeSocket(SocketKind.TEXT, enc.encode(`echo:${dec.decode(message.payload)}`)))]
    if (message.kind === SocketKind.BINARY) return [channel.seal(encodeSocket(SocketKind.BINARY, message.payload))]
    return []
  }

  return {
    serverId,
    fetchRaw,
    socketFrame,
    opened,
    openedHeaders,
    paired,
    counts,
    forget: () => sessions.clear(),
    setOnline: (value: boolean) => {
      online = value
    },
    server: `https://relay.example/s/${serverId}`
  }
}

// The relay's end of a socket, in memory: it opens on its own, passes each send to the desktop and delivers the answers.
class FakeRelayWs {
  readyState = 0
  binaryType = "arraybuffer"
  private readonly handlers = new Map<string, Array<(e: unknown) => void>>()
  constructor(
    readonly url: string,
    private readonly desktopSide: (bytes: Uint8Array) => Uint8Array[]
  ) {
    setTimeout(() => {
      this.readyState = 1
      this.emit("open", {})
    }, 0)
  }
  addEventListener(type: string, fn: (e: unknown) => void) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), fn])
  }
  removeEventListener() {}
  send(data: Uint8Array) {
    for (const out of this.desktopSide(new Uint8Array(data))) setTimeout(() => this.emit("message", { data: new Uint8Array(out).buffer }), 0)
  }
  close(code = 1000) {
    this.readyState = 3
    this.emit("close", { code })
  }
  private emit(type: string, e: unknown) {
    for (const fn of this.handlers.get(type) ?? []) fn(e)
  }
}

// A phone's device, as pairing leaves it: its key, and its name.
function phone(id: string) {
  const secret = p256.utils.randomSecretKey()
  return { id, secretKey: Base64Url.encode(secret), point: p256.getPublicKey(secret, false) }
}

const deviceOf = (server: string, p: { id: string; secretKey: string }): Device => ({ server, deviceId: p.id, name: "phone", fingerprint: "", secretKey: p.secretKey })

describe("a relay socket on the phone", () => {
  test("the browser panel's on-properties get text and images, and its headers go out with the open", async () => {
    const d = desktop()
    const p = phone("phone-1")
    d.paired.set("phone-1", p.point)
    const Socket = class extends FakeRelayWs {
      constructor(url: string) {
        super(url, d.socketFrame)
      }
    } as unknown as new (url: string) => WebSocket
    const headers = { authorization: "Bearer token", "x-signature": "proof" }
    const ws = relaySocket(deviceOf(d.server, p), "/api/browser?chat=c1", { WebSocket: Socket, fetchRaw: d.fetchRaw, headers })
    const got: unknown[] = []
    const both = new Promise<void>((resolve) => {
      ws.onmessage = (e) => {
        got.push(e.data)
        if (got.length === 2) resolve()
      }
    })
    ws.send("state")
    ws.send(new Uint8Array([1, 2, 3]))
    await both
    expect(got[0]).toBe("echo:state")
    expect(got[1]).toBeInstanceOf(ArrayBuffer)
    expect(new Uint8Array(got[1] as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 3]))
    expect(d.openedHeaders[0]).toEqual(headers)
  })

  test("text goes to the desktop sealed, and comes back sealed, after the session opens", async () => {
    const d = desktop()
    const p = phone("phone-1")
    d.paired.set("phone-1", p.point)
    const Socket = class extends FakeRelayWs {
      constructor(url: string) {
        super(url, d.socketFrame)
      }
    } as unknown as new (url: string) => WebSocket
    const ws = relaySocket(deviceOf(d.server, p), "/echo", { WebSocket: Socket, fetchRaw: d.fetchRaw })
    const answer = new Promise<unknown>((resolve) => ws.addEventListener("message", (e) => resolve(e.data)))
    ws.send("hi")
    expect(await answer).toBe("echo:hi")
    expect(d.opened).toEqual(["/echo"])
  })

  test("messages sent before the session opens reach the desktop in order", async () => {
    const d = desktop()
    const p = phone("phone-1")
    d.paired.set("phone-1", p.point)
    const Socket = class extends FakeRelayWs {
      constructor(url: string) {
        super(url, d.socketFrame)
      }
    } as unknown as new (url: string) => WebSocket
    const ws = relaySocket(deviceOf(d.server, p), "/rpc", { WebSocket: Socket, fetchRaw: d.fetchRaw })
    const got: unknown[] = []
    const both = new Promise<void>((resolve) =>
      ws.addEventListener("message", (e) => {
        got.push(e.data)
        if (got.length === 2) resolve()
      })
    )
    ws.send("a")
    ws.send("b")
    await both
    expect(got).toEqual(["echo:a", "echo:b"])
  })

  test("a socket whose session is refused closes with 4001, and the phone learns it", async () => {
    const d = desktop()
    const stranger = phone("stranger")
    const Socket = class extends FakeRelayWs {
      constructor(url: string) {
        super(url, d.socketFrame)
      }
    } as unknown as new (url: string) => WebSocket
    const ws = relaySocket(deviceOf(d.server, stranger), "/rpc", { WebSocket: Socket, fetchRaw: d.fetchRaw })
    const closed = new Promise<number | undefined>((resolve) => ws.addEventListener("close", (e) => resolve(e.code)))
    expect(await closed).toBe(4001)
    expect(ws.readyState).toBe(3)
  })
})

describe("the phone's relay device", () => {
  test("a relay address is recognised, and any other address is not", () => {
    expect(relayBaseOf("https://relay.example/s/abc-DEF_1")).toEqual({ origin: "https://relay.example", serverId: "abc-DEF_1" })
    expect(relayBaseOf("https://zorel.example.com")).toBeUndefined()
    expect(relayBaseOf("https://relay.example/s/abc/api")).toBeUndefined()
  })

  test("a picture of the desktop comes through the relay as a data URI of its bytes", async () => {
    const d = desktop()
    const p = phone("phone-1")
    d.paired.set("phone-1", p.point)
    const uri = await relayPicture(deviceOf(d.server, p), `${d.server}/api/chats/c1/file/raw?path=a.png`, d.fetchRaw)
    // The fake desktop answers JSON to any path: the data URI carries that answer, typed as the desktop sent it.
    expect(uri.startsWith("data:application/json;base64,")).toBe(true)
    const body = Buffer.from(uri.slice(uri.indexOf(",") + 1), "base64").toString("utf8")
    expect(JSON.parse(body)).toEqual({ method: "GET", path: "/api/chats/c1/file/raw?path=a.png" })
  })

  test("an invite's address keeps its path; plain http is allowed only to an address on the phone's network", () => {
    expect(serverOrigin("https://relay.example/s/abc-DEF")).toBe("https://relay.example/s/abc-DEF")
    expect(serverOrigin("http://192.168.0.3:4318/s/abc")).toBe("http://192.168.0.3:4318/s/abc")
    expect(serverOrigin("http://10.0.0.5:4318/s/abc")).toBe("http://10.0.0.5:4318/s/abc")
    expect(serverOrigin("http://relay.example/s/abc")).toBeUndefined()
    expect(serverOrigin("http://8.8.8.8:4318/s/abc")).toBeUndefined()
  })

  test("a request under the relay address is answered by the desktop's app, sealed", async () => {
    const d = desktop()
    const p = phone("phone-1")
    d.paired.set("phone-1", p.point)
    const res = await relayCall(deviceOf(d.server, p), `${d.server}/api/chats?x=1`, { method: "GET" }, d.fetchRaw)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ method: "GET", path: "/api/chats?x=1" })
  })

  test("a relay device's fetch (the API client's) goes sealed to the desktop's app, never to the relay address", async () => {
    const d = desktop()
    const p = phone("phone-api")
    d.paired.set("phone-api", p.point)
    const device = deviceOf(d.server, p)
    const plain: string[] = []
    const raw = (url: string, init: { method: string; body: Uint8Array }) => {
      plain.push(url)
      return d.fetchRaw(url, init)
    }
    await relayHello(device, raw)
    const res = await relayFetch(device, raw)(new URL(`${d.server}/api/agents`), { method: "GET", headers: { authorization: "Bearer relay" } })
    expect(await res.json()).toEqual({ method: "GET", path: "/api/agents" })
    const post = await relayFetch(device, raw)(`${d.server}/api/chats`, { method: "POST", body: "{}" })
    expect(await post.json()).toEqual({ method: "POST", path: "/api/chats" })
    expect(d.counts.hellos).toBe(1) // the sign-in's session serves the calls after it
    expect(new Set(plain)).toEqual(new Set([`${d.server}/msg`])) // only the sealed endpoint is ever asked
  })

  test("a relay device's sign-in says signed_out when the desktop doesn't know it", async () => {
    const d = desktop()
    await expect(relayHello(deviceOf(d.server, phone("gone")), d.fetchRaw)).rejects.toMatchObject({ code: "signed_out" })
  })

  test("one session serves many requests", async () => {
    const d = desktop()
    const p = phone("phone-1")
    d.paired.set("phone-1", p.point)
    const device = deviceOf(d.server, p)
    await relayCall(device, `${d.server}/api/chats`, {}, d.fetchRaw)
    await relayCall(device, `${d.server}/api/agents`, {}, d.fetchRaw)
    expect(d.counts.hellos).toBe(1)
  })

  test("a session the desktop forgot is opened again, once, and the request goes through", async () => {
    const d = desktop()
    const p = phone("phone-1")
    d.paired.set("phone-1", p.point)
    const device = deviceOf(d.server, p)
    await relayCall(device, `${d.server}/api/chats`, {}, d.fetchRaw)
    d.forget()
    const res = await relayCall(device, `${d.server}/api/chats`, {}, d.fetchRaw)
    expect(res.status).toBe(200)
    expect(d.counts.hellos).toBe(2)
  })

  test("a desktop that isn't on the relay gives an error, not an answer", async () => {
    const d = desktop()
    const p = phone("phone-1")
    d.paired.set("phone-1", p.point)
    d.setOnline(false)
    await expect(relayCall(deviceOf(d.server, p), `${d.server}/api/chats`, {}, d.fetchRaw)).rejects.toThrow("not connected to the relay")
  })

  test("a phone the desktop doesn't know is refused", async () => {
    const d = desktop()
    const stranger = phone("stranger")
    await expect(relayCall(deviceOf(d.server, stranger), `${d.server}/api/chats`, {}, d.fetchRaw)).rejects.toMatchObject({ code: "signed_out" })
  })

  test("a claim with the desktop's code stores the phone, and the phone can then read the desktop", async () => {
    const d = desktop("GOOD-CODE")
    const p = phone("phone-2")
    const device = await claimThroughRelay(d.server, { code: "GOOD-CODE", name: "Gustavo's iPhone", deviceId: p.id, secretKey: p.secretKey }, d.fetchRaw)
    expect(device.deviceId).toBe("phone-2")
    expect(device.fingerprint).toBe(d.serverId)
    expect((await relayCall(device, `${d.server}/api/chats`, {}, d.fetchRaw)).status).toBe(200)
  })

  test("a claim with a wrong code is refused, and stores nothing", async () => {
    const d = desktop("GOOD-CODE")
    const p = phone("phone-3")
    const claim = claimThroughRelay(d.server, { code: "WRONG", name: "x", deviceId: p.id, secretKey: p.secretKey }, d.fetchRaw)
    await expect(claim).rejects.toBeInstanceOf(PairingError)
    await expect(claim).rejects.toMatchObject({ code: "code_invalid" })
    expect(d.paired.has("phone-3")).toBe(false)
  })
})

describe("push", () => {
  test("needs a project id and a computer reached through the relay", () => {
    const relayed = { server: "https://relay.example/s/abc" }
    expect(pushBlocker(relayed, undefined)).toBe("noProjectId")
    expect(pushBlocker({ server: "http://192.168.0.2:4000" }, "p1")).toBe("notRelay")
    expect(pushBlocker(relayed, "p1")).toBeUndefined()
  })
})
