import { describe, expect, test } from "bun:test"
import { p256 } from "@noble/curves/nist.js"
import { decodeResponse, encodeRequest } from "@zorel/contracts/relay-http"
import { fingerprintOfPoint, startClaim, startHandshake } from "@zorel/contracts/seal"
import { Effect, Scope } from "effect"
import { startRelay } from "../../../relay/src/test-relay"
import { held } from "#server/fixtures/held"
import { type Bridge, type BridgeKeys, connectRelay, createBridge, type PairingClaim } from "./relay-bridge"

const enc = new TextEncoder()
const dec = new TextDecoder()

// The app behind the bridge: it answers with what it was asked, so the tests can see the request arrive.
const echoApp = async (req: Request) =>
  new Response(JSON.stringify({ method: req.method, path: new URL(req.url).pathname, query: new URL(req.url).search, body: await req.text() }), {
    headers: { "content-type": "application/json" }
  })

// A server (its identity key) and one paired phone (its device key), as the two keys are made in the real app.
function world(overrides: Partial<BridgeKeys> & { now?: () => number } = {}) {
  const serverSecret = p256.utils.randomSecretKey()
  const deviceSecret = p256.utils.randomSecretKey()
  const serverKey = p256.getPublicKey(serverSecret, false)
  const serverId = fingerprintOfPoint(serverKey)
  const keys: BridgeKeys = {
    serverId,
    publicPoint: serverKey,
    publicJwk: { kty: "EC", crv: "P-256" },
    sign: async (text) => p256.sign(enc.encode(text), serverSecret),
    deviceKeyOf: (id) => (id === "phone-1" ? p256.getPublicKey(deviceSecret, false) : undefined),
    claim: () => false,
    signature: () => Effect.succeed("absent"),
    serve: (req) => Effect.promise(() => echoApp(req)),
    local: { base: "ws://127.0.0.1:1", headers: () => ({}) },
    ...overrides
  }
  const made = Effect.runSync(Scope.provide(createBridge(keys, overrides.now), Scope.makeUnsafe()))
  const bridge = { ...made, answer: (body: Uint8Array) => Effect.runPromise(made.answer(body)) }
  const pair = (deviceId = "phone-1", secret = deviceSecret) => startHandshake({ deviceId, deviceSecret: secret, serverId })
  return { bridge, pair, deviceSecret, serverId }
}

// A phone opens a session through the bridge; the channel it gets back is its end of the sealing.
async function open(w: ReturnType<typeof world>) {
  const hs = w.pair()
  const channel = hs.finish(await w.bridge.answer(hs.bytes))
  if (!channel) throw new Error("the session should have opened")
  return channel
}

const get = (path: string) => encodeRequest({ method: "GET", path, headers: {}, body: new Uint8Array() })
const claimRequest = (body: unknown) => encodeRequest({ method: "POST", path: "/relay/claim", headers: {}, body: enc.encode(JSON.stringify(body)) })

describe("the bridge's answers", () => {
  test("a known device opens a session, and a sealed request is answered sealed", async () => {
    const w = world()
    const channel = await open(w)
    const res = decodeResponse(channel.open(await w.bridge.answer(channel.seal(get("/api/chats?x=1"))))!)
    expect(res?.status).toBe(200)
    expect(JSON.parse(dec.decode(res!.body))).toEqual({ method: "GET", path: "/api/chats", query: "?x=1", body: "" })
  })

  test("a request body reaches the app", async () => {
    const w = world({ signature: () => Effect.succeed("valid") }) // a POST to the app is a decision: it needs the phone's signature
    const channel = await open(w)
    const sent = encodeRequest({ method: "POST", path: "/api/notes", headers: { "content-type": "text/plain" }, body: enc.encode("hello body") })
    const res = decodeResponse(channel.open(await w.bridge.answer(channel.seal(sent)))!)
    expect(JSON.parse(dec.decode(res!.body)).body).toBe("hello body")
  })

  // The path was checked as text and run as a URL: "//x/api/keys" passed as "/x/api/keys" and ran as "/api/keys".
  test("a path that reads one way and runs another reaches nothing", async () => {
    const asked: string[] = []
    const w = world({ signature: () => Effect.succeed("valid"), serve: (req) => Effect.promise(() => (asked.push(req.url), echoApp(req))) })
    const channel = await open(w)
    for (const path of ["//x/api/workspace/export", "/\\x/api/keys", "/\t/x/api/keys", "http://x/api/keys", "/x\\..\\api\\keys", "/x/../api/keys", "/api/keys"]) {
      const answer = await w.bridge.answer(channel.seal(get(path)))
      const status = answer.length ? decodeResponse(channel.open(answer)!)!.status : 400 // no answer: not even a request
      expect([path, status === 400 || status === 403]).toEqual([path, true])
    }
    expect(asked).toEqual([])
  })

  test("a device the server doesn't know is refused, and gets no session", async () => {
    const w = world()
    const hs = w.pair("stranger")
    const reply = await w.bridge.answer(hs.bytes)
    expect(reply.length).toBe(0)
    expect(hs.finish(reply)).toBeUndefined()
    expect(w.bridge.sessionCount()).toBe(0)
  })

  test("a sealed request with no session behind it is refused", async () => {
    const other = world()
    const w = world()
    const channel = await open(other)
    expect((await w.bridge.answer(channel.seal(get("/api/chats")))).length).toBe(0)
  })

  test("a replayed sealed request is refused the second time", async () => {
    const w = world()
    const channel = await open(w)
    const frame = channel.seal(get("/api/chats"))
    expect((await w.bridge.answer(frame)).length).toBeGreaterThan(0)
    expect((await w.bridge.answer(frame)).length).toBe(0)
  })

  test("a request the app fails on gets a sealed 500", async () => {
    const w = world({
      serve: () => Effect.fail(new Error("boom"))
    })
    const channel = await open(w)
    const res = decodeResponse(channel.open(await w.bridge.answer(channel.seal(get("/api/chats"))))!)
    expect(res?.status).toBe(500)
  })

  test("a session unused for an hour is forgotten, and its requests are refused", async () => {
    let clock = 0
    const w = world({ now: () => clock })
    const channel = await open(w)
    clock = 2 * 60 * 60_000
    expect((await w.bridge.answer(channel.seal(get("/api/chats")))).length).toBe(0)
    expect(w.bridge.sessionCount()).toBe(0)
  })
})

test("a phone registers its push token for its own device only; anything else is refused", async () => {
  const saved: Array<[string, string]> = []
  const w = world({ pushToken: (id, token) => saved.push([id, token]) })
  const channel = await open(w)
  const send = (token: unknown) => encodeRequest({ method: "POST", path: "/relay/push-token", headers: {}, body: enc.encode(JSON.stringify({ token })) })
  expect(decodeResponse(channel.open(await w.bridge.answer(channel.seal(send("ExponentPushToken[abc-123]"))))!)?.status).toBe(200)
  expect(decodeResponse(channel.open(await w.bridge.answer(channel.seal(send("not a token"))))!)?.status).toBe(400)
  expect(saved).toEqual([["phone-1", "ExponentPushToken[abc-123]"]])
})

describe("the signature of a phone's request", () => {
  test("a request that decides for everyone is refused without the phone's signature", async () => {
    const w = world()
    const channel = await open(w)
    const decide = encodeRequest({ method: "POST", path: "/api/unlisted-decision", headers: {}, body: enc.encode("{}") })
    expect(decodeResponse(channel.open(await w.bridge.answer(channel.seal(decide)))!)?.status).toBe(403)
    expect(dec.decode(decodeResponse(channel.open(await w.bridge.answer(channel.seal(decide)))!)!.body)).toContain("signature_required")
  })

  test("the same request, signed by an active device, goes through", async () => {
    const w = world({ signature: () => Effect.succeed("valid") })
    const channel = await open(w)
    const decide = encodeRequest({ method: "POST", path: "/api/unlisted-decision", headers: {}, body: enc.encode("{}") })
    expect(decodeResponse(channel.open(await w.bridge.answer(channel.seal(decide)))!)?.status).toBe(200)
  })

  test("a signature that doesn't check out is refused, even on a read", async () => {
    const w = world({ signature: () => Effect.succeed("invalid") })
    const channel = await open(w)
    const res = decodeResponse(channel.open(await w.bridge.answer(channel.seal(get("/api/chats"))))!)
    expect(res?.status).toBe(403)
    expect(dec.decode(res!.body)).toContain("bad_signature")
  })

  test("a read needs no signature", async () => {
    const w = world()
    const channel = await open(w)
    expect(decodeResponse(channel.open(await w.bridge.answer(channel.seal(get("/api/chats"))))!)?.status).toBe(200)
  })
  test("a phone is a member of this computer: an admin route is refused, even as a read", async () => {
    const w = world()
    const channel = await open(w)
    expect(decodeResponse(channel.open(await w.bridge.answer(channel.seal(get("/api/keys"))))!)?.status).toBe(403)
    expect(decodeResponse(channel.open(await w.bridge.answer(channel.seal(get("/api/chats"))))!)?.status).toBe(200)
  })
})

describe("a new phone's claim", () => {
  test("the claim is sealed, reaches the store with the new key, and its session is then spent", async () => {
    const claims: PairingClaim[] = []
    const w = world({
      claim: (c) => {
        claims.push(c)
        return true
      }
    })
    const hs = startClaim({ deviceId: "phone-2", deviceSecret: p256.utils.randomSecretKey(), serverId: w.serverId })
    const channel = hs.finish(await w.bridge.answer(hs.bytes))!
    const res = decodeResponse(channel.open(await w.bridge.answer(channel.seal(claimRequest({ code: "ABCD-1234", name: "Gustavo's iPhone", kind: "phone", installationId: "install-1" }))))!)
    expect(res?.status).toBe(201)
    expect(claims).toHaveLength(1)
    expect(claims[0]).toMatchObject({ deviceId: "phone-2", code: "ABCD-1234", name: "Gustavo's iPhone", kind: "phone", installationId: "install-1" })
    expect(claims[0]!.publicKey.length).toBe(65)
    expect(w.bridge.sessionCount()).toBe(0)
  })

  test("a claim session answers nothing but the claim", async () => {
    const w = world()
    const hs = startClaim({ deviceId: "phone-3", deviceSecret: p256.utils.randomSecretKey(), serverId: w.serverId })
    const channel = hs.finish(await w.bridge.answer(hs.bytes))!
    expect((await w.bridge.answer(channel.seal(get("/api/chats")))).length).toBe(0)
  })

  test("a refused code gets 403 and no device is stored", async () => {
    const w = world({ claim: () => false })
    const hs = startClaim({ deviceId: "phone-4", deviceSecret: p256.utils.randomSecretKey(), serverId: w.serverId })
    const channel = hs.finish(await w.bridge.answer(hs.bytes))!
    const res = decodeResponse(channel.open(await w.bridge.answer(channel.seal(claimRequest({ code: "WRONG", name: "x", kind: "phone" }))))!)
    expect(res?.status).toBe(403)
  })

  test("a claim with a malformed body is answered 400, not dropped", async () => {
    const w = world()
    const hs = startClaim({ deviceId: "phone-5", deviceSecret: p256.utils.randomSecretKey(), serverId: w.serverId })
    const channel = hs.finish(await w.bridge.answer(hs.bytes))!
    const bad = encodeRequest({ method: "POST", path: "/relay/claim", headers: {}, body: enc.encode("not json") })
    expect(decodeResponse(channel.open(await w.bridge.answer(channel.seal(bad)))!)?.status).toBe(400)
  })
})

// The whole path, with the real relay in memory: the server connects out, the phone opens a session through the relay
// and a sealed request comes back answered. Nothing here sees a request in plain text except the two ends.
describe("through the relay", () => {
  test("a phone reaches the server through the relay, sealed both ways", async () => {
    const serverSecret = p256.utils.randomSecretKey()
    const deviceSecret = p256.utils.randomSecretKey()
    const serverKey = p256.getPublicKey(serverSecret, false)
    const jwk = { kty: "EC", crv: "P-256", x: Buffer.from(serverKey.slice(1, 33)).toString("base64url"), y: Buffer.from(serverKey.slice(33, 65)).toString("base64url") }
    // The server's id is the fingerprint the relay computes from the key: SHA-256 of the SPKI, base64url.
    const imported = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"])
    const serverId = Buffer.from(await crypto.subtle.digest("SHA-256", await crypto.subtle.exportKey("spki", imported))).toString("base64url")

    const relay = await startRelay()
    const port = new URL(relay.url).port
    const bridge = await held(connectRelay(
      `ws://127.0.0.1:${port}`,
      {
        serverId,
        publicPoint: serverKey,
        publicJwk: jwk,
        sign: async (text) => p256.sign(enc.encode(text), serverSecret),
        deviceKeyOf: (id) => (id === "phone-1" ? p256.getPublicKey(deviceSecret, false) : undefined),
        claim: () => false,
        signature: () => Effect.succeed("absent"),
        serve: (req) => Effect.promise(() => echoApp(req)),
        local: { base: "ws://127.0.0.1:1", headers: () => ({}) }
      }
    ))
    try {
      const phone = `http://127.0.0.1:${port}/s/${serverId}/msg`
      const hs = startHandshake({ deviceId: "phone-1", deviceSecret, serverId })
      // The server connects in the background: until it has signed in, the relay answers 503.
      let reply = new Response(null, { status: 503 })
      for (let i = 0; i < 60 && reply.status === 503; i++) {
        reply = await fetch(phone, { method: "POST", body: hs.bytes })
        if (reply.status === 503) await new Promise((r) => setTimeout(r, 50))
      }
      const channel = hs.finish(new Uint8Array(await reply.arrayBuffer()))
      expect(channel).toBeDefined()
      const answer = await fetch(phone, { method: "POST", body: new Uint8Array(channel!.seal(get("/api/chats?via=relay"))) })
      const res = decodeResponse(channel!.open(new Uint8Array(await answer.arrayBuffer()))!)
      expect(res?.status).toBe(200)
      expect(JSON.parse(dec.decode(res!.body)).query).toBe("?via=relay")
    } finally {
      await bridge.stop()
      await relay.dispose()
    }
  })
})

test("a lost relay connection ends its phones' sockets here, and the server connects again; stopping it closes the connection for good", async () => {
  const log: string[] = []
  const bridge = { openSocket: (key: string) => log.push(`open ${key.slice(0, 2)}`), socketClosed: (key: string) => log.push(`closed ${key.slice(0, 2)}`) } as unknown as Bridge
  let up = 0
  // A relay that opens a phone's socket (id ab…, kind 2) and drops its first connection.
  const relay = Bun.serve({
    port: 0,
    fetch: (req, srv) => (srv.upgrade(req) ? undefined : new Response("no", { status: 400 })),
    websocket: {
      open(ws) {
        ws.send(Uint8Array.from([...new Array(16).fill(0xab), 2]))
        if (++up === 1) ws.close()
      },
      message() {},
      close: () => void log.push("down")
    }
  })
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 300 && !ok(); i++) await Bun.sleep(10)
    expect(ok()).toBe(true)
  }
  const link = await held(connectRelay(`ws://127.0.0.1:${relay.port}`, { serverId: "s" } as BridgeKeys, bridge))
  await until(() => log.filter((l) => l === "open ab").length === 2) // again, after its pause
  expect(log.indexOf("closed ab")).toBeLessThan(log.lastIndexOf("open ab"))
  await link.stop()
  await until(() => log.filter((l) => l === "down").length === 2)
  await Bun.sleep(1200) // longer than the pause: no third connection
  expect(up).toBe(2)
  await relay.stop(true)
})
