import { describe, expect, test } from "bun:test"
import { p256 } from "@noble/curves/nist.js"
import { SocketKind, decodeSocket, encodeSocket } from "@zorel/contracts/relay-http"
import { startHandshake } from "@zorel/contracts/seal"
import { createRelay, LIMITS } from "../../relay/src/relay.ts"
import { connectRelay, withoutControl } from "./relay-bridge.ts"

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
async function rig(localHeaders: Record<string, string> = {}, signature: () => Promise<"absent" | "valid" | "invalid"> = async () => "absent") {
  const serverSecret = p256.utils.randomSecretKey()
  const deviceSecret = p256.utils.randomSecretKey()
  const serverKey = p256.getPublicKey(serverSecret, false)
  const jwk = { kty: "EC", crv: "P-256", x: b64u(serverKey.slice(1, 33)), y: b64u(serverKey.slice(33, 65)) }
  const imported = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"])
  const serverId = b64u(await crypto.subtle.digest("SHA-256", await crypto.subtle.exportKey("spki", imported)))
  const echo = echoServer()
  const relay = createRelay(LIMITS, () => {})
  const srv = Bun.serve({ port: 0, fetch: relay.fetch, websocket: relay.websocket })
  const link = connectRelay(
    `ws://127.0.0.1:${srv.port}`,
    {
      serverId,
      publicPoint: serverKey,
      publicJwk: jwk,
      sign: async (text) => p256.sign(enc.encode(text), serverSecret),
      deviceKeyOf: (id) => (id === "phone-1" ? p256.getPublicKey(deviceSecret, false) : undefined),
      claim: () => false,
      signature,
      serve: async () => new Response("unused"),
      local: { base: `ws://127.0.0.1:${echo.port}`, headers: () => localHeaders }
    },
    () => {}
  )
  // Until the server has signed in, the relay answers 503 to a phone.
  const url = `http://127.0.0.1:${srv.port}/s/${serverId}/msg`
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
    socketUrl: `ws://127.0.0.1:${srv.port}/s/${serverId}/ws`,
    stop() {
      link.stop()
      srv.stop(true)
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
    const r = await rig({}, async () => "absent")
    try {
      const phone = phoneSocket(r.socketUrl)
      await phone.opened
      phone.send(r.channel.seal(encodeSocket(SocketKind.OPEN, enc.encode(JSON.stringify({ path: "/api/browser?chat=c1" })))))
      phone.send(r.channel.seal(encodeSocket(SocketKind.TEXT, enc.encode("take"))))
      expect(await Promise.race([phone.next().then(() => "answered"), Bun.sleep(400).then(() => "silence")])).toBe("silence")
      phone.close()
    } finally {
      r.stop()
    }
  })

  test("a browser socket opened signed drives: its frames reach the browser", async () => {
    const r = await rig({}, async () => "valid")
    try {
      const phone = phoneSocket(r.socketUrl)
      await phone.opened
      phone.send(r.channel.seal(encodeSocket(SocketKind.OPEN, enc.encode(JSON.stringify({ path: "/api/browser?chat=c1" })))))
      phone.send(r.channel.seal(encodeSocket(SocketKind.TEXT, enc.encode("hi"))))
      expect(dec.decode(decodeSocket(r.channel.open(await phone.next())!)!.payload)).toBe("echo:hi")
      phone.close()
    } finally {
      r.stop()
    }
  })

  test("an unsigned socket that calls the decide RPC is closed", async () => {
    const r = await rig({}, async () => "absent")
    try {
      const phone = phoneSocket(r.socketUrl)
      await phone.opened
      phone.send(r.channel.seal(encodeSocket(SocketKind.OPEN, enc.encode(JSON.stringify({ path: "/rpc" })))))
      phone.send(r.channel.seal(encodeSocket(SocketKind.TEXT, enc.encode(JSON.stringify({ _tag: "Request", id: "1", tag: "decide", payload: {} })))))
      expect((await phone.closed).code).toBe(1000)
    } finally {
      r.stop()
    }
  })

  test("a socket whose signature doesn't check out is closed when it opens", async () => {
    const r = await rig({}, async () => "invalid")
    try {
      const phone = phoneSocket(r.socketUrl)
      await phone.opened
      phone.send(r.channel.seal(encodeSocket(SocketKind.OPEN, enc.encode(JSON.stringify({ path: "/rpc" })))))
      expect((await phone.closed).code).toBe(1000)
    } finally {
      r.stop()
    }
  })
})

describe("sockets through the relay", () => {
  test("the phone's headers reach the server's socket, but the session secret is the server's own", async () => {
    const r = await rig({ "x-zorel-token": "server-secret" })
    try {
      const phone = phoneSocket(r.socketUrl)
      await phone.opened
      const headers = { "x-probe": "from-phone", "x-zorel-token": "phone-tries" }
      phone.send(r.channel.seal(encodeSocket(SocketKind.OPEN, enc.encode(JSON.stringify({ path: "/echo", headers })))))
      phone.send(r.channel.seal(encodeSocket(SocketKind.TEXT, enc.encode("headers?"))))
      expect(dec.decode(decodeSocket(r.channel.open(await phone.next())!)!.payload)).toBe("from-phone|server-secret")
      phone.close()
    } finally {
      r.stop()
    }
  })

  test("a phone's socket reaches the server's socket, and each message comes back sealed, in order", async () => {
    const r = await rig()
    try {
      const phone = phoneSocket(r.socketUrl)
      await phone.opened
      phone.send(r.channel.seal(encodeSocket(SocketKind.OPEN, enc.encode(JSON.stringify({ path: "/echo" })))))
      phone.send(r.channel.seal(encodeSocket(SocketKind.TEXT, enc.encode("hi"))))
      phone.send(r.channel.seal(encodeSocket(SocketKind.TEXT, enc.encode("again"))))
      const first = decodeSocket(r.channel.open(await phone.next())!)
      const second = decodeSocket(r.channel.open(await phone.next())!)
      expect([first?.kind, dec.decode(first!.payload)]).toEqual([SocketKind.TEXT, "echo:hi"])
      expect([second?.kind, dec.decode(second!.payload)]).toEqual([SocketKind.TEXT, "echo:again"])
      phone.close()
    } finally {
      r.stop()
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
      r.stop()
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
      r.stop()
    }
  })
})
