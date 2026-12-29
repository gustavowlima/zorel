import { describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { p256 } from "@noble/curves/nist.js"
import { SocketKind, decodeResponse, decodeSocket, encodeRequest, encodeSocket } from "@zorel/contracts/relay-http"
import { startClaim, startHandshake } from "@zorel/contracts/seal"
import { Effect } from "effect"
import { mkdtempSync, readdirSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { held } from "#server/fixtures/held"
import { claimPhone, revokePhone } from "./relay-devices"
import { startPhoneLink } from "./relay-start"

const enc = new TextEncoder()
const dec = new TextDecoder()

// A data folder with the real schema, as the app keeps it.
function dataFolder() {
  const dir = mkdtempSync(join(tmpdir(), "zorel-phone-"))
  const dbPath = join(dir, "zorel.db")
  const db = new Database(dbPath)
  const migrations = new URL("../../drizzle/", import.meta.url)
  for (const folder of readdirSync(migrations).sort()) db.exec(readFileSync(new URL(`${folder}/migration.sql`, migrations), "utf8"))
  db.close()
  return { dir, dbPath }
}

// The desktop's own app, behind the bridge: it answers with the path it was asked for.
const echoApp = async (req: Request) => new Response(JSON.stringify({ path: new URL(req.url).pathname, query: new URL(req.url).search }), { headers: { "content-type": "application/json" } })

async function post(url: string, body: Uint8Array) {
  const res = await fetch(url, { method: "POST", body: new Uint8Array(body) })
  return { status: res.status, body: new Uint8Array(await res.arrayBuffer()) }
}

describe("the desktop's phone link, on its network, with a phone on the other side", () => {
  test("the invite's code pairs a phone over the network, and the phone reads the desktop sealed; a revoked phone is refused", async () => {
    const { dir, dbPath } = dataFolder()
    const { value: link, stop } = await held(startPhoneLink({ dbPath, dataDir: dir, serveLocal: (req) => Effect.promise(() => echoApp(req)), localBase: "ws://127.0.0.1:1", localHeaders: () => ({}), port: 0 }))
    const invite = link.invite("127.0.0.1")
    try {
      // The invite is a link a phone opens: its address, the one-time code and the fingerprint it checks.
      expect(invite.link.startsWith("zorel://pair?")).toBe(true)
      const parsed = new URL(invite.link.replace("zorel://pair", "http://invite.local/pair"))
      expect(parsed.searchParams.get("url")).toBe(invite.url)
      expect(parsed.searchParams.get("fp")).toBe(link.serverId)
      expect(invite.url).toBe(`http://127.0.0.1:${link.port}/s/${link.serverId}`)

      const url = `${invite.url}/msg`

      // The new phone claims with the invite's code, sealed inside its own session.
      const phoneSecret = p256.utils.randomSecretKey()
      const claim = startClaim({ deviceId: "phone-1", deviceSecret: phoneSecret, serverId: link.serverId })
      const claimChannel = claim.finish((await post(url, claim.bytes)).body)
      expect(claimChannel).toBeDefined()
      const claimed = await post(
        url,
        claimChannel!.seal(encodeRequest({ method: "POST", path: "/relay/claim", headers: {}, body: enc.encode(JSON.stringify({ code: invite.code, name: "Gustavo's iPhone", kind: "phone" })) }))
      )
      expect(decodeResponse(claimChannel!.open(claimed.body)!)?.status).toBe(201)

      // Paired: the phone opens a normal session and reads the desktop's app over the network.
      const hs = startHandshake({ deviceId: "phone-1", deviceSecret: phoneSecret, serverId: link.serverId })
      const channel = hs.finish((await post(url, hs.bytes)).body)
      expect(channel).toBeDefined()
      const answer = await post(url, channel!.seal(encodeRequest({ method: "GET", path: "/api/chats", headers: {}, body: new Uint8Array() })))
      const res = decodeResponse(channel!.open(answer.body)!)
      expect(res?.status).toBe(200)
      expect(JSON.parse(dec.decode(res!.body)).path).toBe("/api/chats")

      // Revoked: the same phone, with the same key, is refused from now on.
      const db = new Database(dbPath)
      revokePhone(db, "phone-1")
      db.close()
      const again = startHandshake({ deviceId: "phone-1", deviceSecret: phoneSecret, serverId: link.serverId })
      expect((await post(url, again.bytes)).body.length).toBe(0)
    } finally {
      await stop()
    }
  })

  test("Settings › Phone's pairing: a QR for this computer's network address and the server's key, a code that works once; a phone that claims it is listed until it is taken back", async () => {
    const { dir, dbPath } = dataFolder()
    const { value: link, stop } = await held(startPhoneLink({ dbPath, dataDir: dir, serveLocal: (req) => Effect.promise(() => echoApp(req)), localBase: "ws://127.0.0.1:1", localHeaders: () => ({}), port: 0 }))
    try {
      const pairing = link.pairing()
      // A computer with no network address has nothing a phone could reach: no pairing, and no phone listed.
      if (!pairing) return expect(link.phones()).toEqual([])
      const qr = JSON.parse(pairing.qr) as { v: number; url: string; code: string; fp: string }
      expect(qr).toEqual({ v: 1, url: qr.url, code: pairing.code, fp: link.serverId })
      const host = new URL(qr.url).hostname
      expect(qr.url).toBe(`http://${host}:${link.port}/s/${link.serverId}`)
      expect(host).not.toBe("127.0.0.1") // a phone can't reach its own loopback
      expect(pairing.link).toContain(encodeURIComponent(pairing.code))
      expect(pairing.expiresAt).toBeGreaterThan(Date.now())

      // A phone claims the code once; the same code can't add a second phone.
      const db = new Database(dbPath)
      const point = p256.getPublicKey(p256.utils.randomSecretKey(), false)
      expect(claimPhone(db, { deviceId: "phone-a", publicKey: point, code: pairing.code, name: "Ana's iPhone", kind: "phone" })).toBe(true)
      expect(claimPhone(db, { deviceId: "phone-b", publicKey: point, code: pairing.code, name: "Someone else", kind: "phone" })).toBe(false)
      db.close()
      expect(link.phones().map((p) => p.id)).toEqual(["phone-a"])

      // Taken back: it is no longer listed, and its key stops working.
      expect(link.revoke("phone-a")).toBe(true)
      expect(link.phones()).toEqual([])
    } finally {
      await stop()
    }
  })

  test("a phone's socket on the network reaches the desktop's app, sealed both ways", async () => {
    const { dir, dbPath } = dataFolder()
    // The desktop's local app: a WebSocket that echoes what it gets.
    const echo = Bun.serve({
      port: 0,
      fetch: (req, srv) => (srv.upgrade(req) ? undefined : new Response("no", { status: 400 })),
      websocket: {
        message(ws, message) {
          ws.send(`echo:${message}`)
        }
      }
    })
    const { value: link, stop } = await held(startPhoneLink({ dbPath, dataDir: dir, serveLocal: (req) => Effect.promise(() => echoApp(req)), localBase: `ws://127.0.0.1:${echo.port}`, localHeaders: () => ({}), port: 0 }))
    const invite = link.invite("127.0.0.1")
    try {
      const url = `${invite.url}/msg`
      const phoneSecret = p256.utils.randomSecretKey()
      const claim = startClaim({ deviceId: "phone-2", deviceSecret: phoneSecret, serverId: link.serverId })
      const claimChannel = claim.finish((await post(url, claim.bytes)).body)!
      await post(url, claimChannel.seal(encodeRequest({ method: "POST", path: "/relay/claim", headers: {}, body: enc.encode(JSON.stringify({ code: invite.code, name: "Phone", kind: "phone" })) })))
      const hs = startHandshake({ deviceId: "phone-2", deviceSecret: phoneSecret, serverId: link.serverId })
      const channel = hs.finish((await post(url, hs.bytes)).body)!

      const ws = new WebSocket(`ws://127.0.0.1:${link.port}/s/${link.serverId}/ws`)
      ws.binaryType = "arraybuffer"
      const inbox = new Promise<Uint8Array>((resolve) => ws.addEventListener("message", (e) => resolve(new Uint8Array(e.data as ArrayBuffer))))
      await new Promise<void>((resolve) => ws.addEventListener("open", () => resolve()))
      ws.send(new Uint8Array(channel.seal(encodeSocket(SocketKind.OPEN, enc.encode(JSON.stringify({ path: "/rpc" }))))))
      ws.send(new Uint8Array(channel.seal(encodeSocket(SocketKind.TEXT, enc.encode('"hi"')))))
      expect(dec.decode(decodeSocket(channel.open(await inbox)!)!.payload)).toBe('echo:"hi"')
      ws.close()
    } finally {
      await stop()
      echo.stop(true)
    }
  })

  test("the network port serves the sealed endpoints only: any other path is not found", async () => {
    const { dir, dbPath } = dataFolder()
    const { value: link, stop } = await held(startPhoneLink({ dbPath, dataDir: dir, serveLocal: (req) => Effect.promise(() => echoApp(req)), localBase: "ws://127.0.0.1:1", localHeaders: () => ({}), port: 0 }))
    try {
      expect((await fetch(`http://127.0.0.1:${link.port}/api/chats`)).status).toBe(404)
      expect((await fetch(`http://127.0.0.1:${link.port}/s/someone-else/msg`, { method: "POST", body: new Uint8Array() })).status).toBe(404)
    } finally {
      await stop()
    }
  })
})
