// The cloud's pieces that need the real Worker and Room in Miniflare: the limit per identity counted by the identity's own room,
// the notice frame, and the API's refusal when it has no secrets. The fake Google is a local server.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { CALENDAR_CHANNEL, CALENDAR_WEBHOOK, signCloudRequest } from "@zorel/contracts/cloud"
import { Effect } from "effect"
import { b64u } from "./auth"
import { decodeFrame, Kind } from "./protocol"
import { startRelay } from "./test-relay"

let relay: Awaited<ReturnType<typeof startRelay>>
let google: ReturnType<typeof Bun.serve>
beforeAll(async () => {
  google = Bun.serve({ port: 0, fetch: () => Response.json({ access_token: "acc", expires_in: 3599, scope: "s" }) })
  relay = await startRelay({ GOOGLE_CLIENT_ID: "zorel-client", GOOGLE_CLIENT_SECRET: "s".repeat(10), STATE_KEY: "k".repeat(40), GOOGLE_TOKEN_URL: `http://127.0.0.1:${google.port}/token` })
})
afterAll(async () => {
  await relay?.dispose()
  google?.stop(true)
})

async function identity() {
  const kp = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair
  const jwk = await crypto.subtle.exportKey("jwk", kp.publicKey)
  const id = b64u(await crypto.subtle.digest("SHA-256", await crypto.subtle.exportKey("spki", kp.publicKey)))
  return { kp, jwk, id, publicJwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y } as JsonWebKey, sign: (t: string) => Effect.promise(async () => b64u(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, kp.privateKey, new TextEncoder().encode(t)))) }
}
const refresh = async (who: Awaited<ReturnType<typeof identity>>) => {
  const body = JSON.stringify({ refresh_token: "r" })
  const headers = { "content-type": "application/json", ...(await Effect.runPromise(signCloudRequest(who, "POST", "/v1/oauth/google/refresh", body))) }
  return relay.mf.dispatchFetch("http://relay.test/v1/oauth/google/refresh", { method: "POST", headers, body })
}

describe("Zorel Cloud on the Worker", () => {
  test("a signed refresh goes through the real room's counter; the 121st in an hour is 429 with retry-after", async () => {
    const who = await identity()
    for (let i = 0; i < 120; i++) expect((await refresh(who)).status).toBe(200)
    const limited = await refresh(who)
    expect(limited.status).toBe(429)
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0)
    expect((await refresh(await identity())).status).toBe(200) // another identity has its own count
  })

  test("the room consumes a nonce only once per signed action", async () => {
    const who = await identity()
    const rooms = await relay.mf.getDurableObjectNamespace("ROOM")
    const room = rooms.get(rooms.idFromName(who.id))
    const take = (nonce: string) => room.fetch("http://room/limit", {
      headers: { "x-route": "limit", "x-action": "channel", "x-nonce": nonce, "x-expires": String(Date.now() + 60_000) }
    })
    expect((await take("first-request-nonce")).status).toBe(204)
    expect((await take("first-request-nonce")).status).toBe(401)
    expect((await take("second-request-nonce")).status).toBe(204)
  })

  test("a notice reaches the signed-in server as a NOTICE frame; with nobody connected it is dropped", async () => {
    const who = await identity()
    const room = () => relay.mf.getDurableObjectNamespace("ROOM").then((ns) => ns.get(ns.idFromName(who.id)))
    const notice = async () => (await (await room()).fetch("http://room/notice", { method: "POST", headers: { "x-route": "notice" }, body: JSON.stringify({ kind: "calendar", ref: "p1" }) })).headers.get("x-delivered")
    expect(await notice()).toBe("0")
    const res = await relay.mf.dispatchFetch(`http://relay.test/register/${who.id}`, { headers: { Upgrade: "websocket" } })
    const ws = res.webSocket!
    ws.accept()
    const frames: Uint8Array[] = []
    const signedIn = new Promise<void>((resolve) =>
      ws.addEventListener("message", async (e: { data: unknown }) => {
        if (typeof e.data === "string") {
          const m = JSON.parse(e.data) as { t: string; nonce?: string }
          if (m.t === "hello") ws.send(JSON.stringify({ t: "auth", jwk: who.jwk, sig: await Effect.runPromise(who.sign(m.nonce!)) }))
          else if (m.t === "ok") resolve()
        } else frames.push(new Uint8Array(e.data as ArrayBuffer))
      })
    )
    await signedIn
    expect(await notice()).toBe("1")
    await new Promise((r) => setTimeout(r, 100))
    const frame = decodeFrame(frames[0]!)!
    expect(frame.kind).toBe(Kind.NOTICE)
    expect(JSON.parse(new TextDecoder().decode(frame.payload))).toEqual({ kind: "calendar", ref: "p1" })
    ws.close()
  })

  test("a signed calendar webhook reaches the dedicated socket and rejects tampering", async () => {
    const who = await identity()
    const headers = { "content-type": "application/json", ...await Effect.runPromise(signCloudRequest(who, "POST", CALENDAR_CHANNEL, "{}")) }
    const issued = await relay.mf.dispatchFetch(`http://relay.test${CALENDAR_CHANNEL}`, { method: "POST", headers, body: "{}" })
    expect(issued.status).toBe(200)
    const { id, token } = await issued.json() as { id: string; token: string }
    const res = await relay.mf.dispatchFetch(`http://relay.test/register/${who.id}?notices=1`, { headers: { Upgrade: "websocket" } })
    const ws = res.webSocket!
    ws.accept()
    const nextFrame = Promise.withResolvers<Uint8Array>()
    await new Promise<void>((ready) => {
      ws.addEventListener("message", async ({ data }: { data: unknown }) => {
        if (typeof data !== "string") return nextFrame.resolve(new Uint8Array(data as ArrayBuffer))
        const msg = JSON.parse(data)
        if (msg.t === "hello") ws.send(JSON.stringify({ t: "auth", jwk: who.jwk, sig: await Effect.runPromise(who.sign(msg.nonce)) }))
        if (msg.t === "ok") ready()
      })
    })
    const notice = (channelToken: string, state: string) => relay.mf.dispatchFetch(`http://relay.test${CALENDAR_WEBHOOK}`, {
      method: "POST", headers: { "x-goog-channel-id": id, "x-goog-channel-token": channelToken, "x-goog-resource-state": state }
    })
    expect((await notice(token + "x", "exists")).status).toBe(403)
    expect((await notice(token, "sync")).headers.get("x-delivered")).toBeNull()
    expect((await notice(token, "exists")).headers.get("x-delivered")).toBe("1")
    const frame = decodeFrame(await nextFrame.promise)!
    expect(frame.kind).toBe(Kind.NOTICE)
    expect(JSON.parse(new TextDecoder().decode(frame.payload))).toEqual({ kind: "calendar", ref: id })
    ws.close()
  })

  test("a frame kind an older server doesn't know is dropped by decodeFrame, not an error", () => {
    const frame = new Uint8Array(17)
    frame[16] = 99
    expect(decodeFrame(frame)).toBeUndefined()
  })
})
