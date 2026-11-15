// The phone's pairing against the server's real front door (apps/server/src/server-routes.ts, devices.ts) on a
// temporary database: codes made by the server's own pairing.ts, every request through the same guard a phone meets
// (no cookie, no Origin). A change on either side that breaks the phone fails here, not on someone's phone.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Exit, Layer, Scope } from "effect"
import { HttpRouter } from "effect/http"
import { makeAuth, migrateAuth, type ZorelAuth } from "../../server/src/auth.ts"
import { Store } from "../../server/src/db.ts"
import { serverIdentity } from "../../server/src/devices.ts"
import { codeKey as serverCodeKey, issueCode } from "../../server/src/pairing.ts"
import { Runtime } from "../../server/src/runtime.ts"
import { serverModeFrom } from "../../server/src/server-mode.ts"
import { serverRoutes } from "../../server/src/server-routes.ts"
import { claim, codeKey, type Fetch, newSecretKey, openSession, type PairingError, pairingCode, parsePairing, publicJwk, serverInfo, serverOrigin, signText } from "./pairing.ts"

const URL_ = "https://z.example"
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))
const nonce = () => Buffer.from(random(18)).toString("base64url")
const failure = (p: Promise<unknown>) => p.then(() => "ok", (e: PairingError) => e.code)

const dir = mkdtempSync(join(tmpdir(), "zorel-mobile-"))
const scope = Scope.makeUnsafe()
let a: ZorelAuth
let http: Fetch
let fingerprint: string
let dispose = async () => {}

beforeAll(async () => {
  const dbPath = join(dir, "zorel.db")
  const mode = serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: URL_, ZOREL_LISTEN: "127.0.0.1:4317" })!
  a = makeAuth({ dbPath, secret: "t".repeat(43), mode })
  const identity = await serverIdentity(undefined, async () => {})
  await migrateAuth(a)
  // What the routes ask for on each request: the store (the server's tables, migrated here) and the runtime, which
  // only an approval reaches (the phone doesn't approve yet, M3).
  const services = await Effect.runPromise(Layer.buildWithScope(Layer.mergeAll(Store.layer(dbPath), Layer.succeed(Runtime, {} as never)), scope))
  fingerprint = identity.fingerprint
  // Given to the whole chain: the routes and the guard in front of them (its visibility check reads the store).
  const web = HttpRouter.toWebHandler(serverRoutes(mode, a, identity), { disableLogger: true, middleware: (effect) => Effect.provide(effect, services) })
  http = (url, init) => web.handler(new Request(url, init))
  dispose = () => web.dispose()
})
afterAll(async () => {
  await dispose()
  await Effect.runPromise(Scope.close(scope, Exit.void))
  a.db.close()
  rmSync(dir, { recursive: true, force: true })
})

test("what the person types: an HTTPS address (scheme optional) and a code forgiving case, dashes and look-alikes", () => {
  expect(serverOrigin("zorel.example.com/team")).toBe("https://zorel.example.com")
  expect(serverOrigin("http://127.0.0.1:4417")).toBe("http://127.0.0.1:4417")
  expect(serverOrigin("http://192.168.0.5")).toBeUndefined()
  expect(serverOrigin(" ")).toBeUndefined()
  for (const typed of [" k7q4-m2xb 9trd ", "oi1l-0000-1111", "K7Q4M2XB9TRD"]) expect(codeKey(typed)).toBe(serverCodeKey(typed))
  expect(pairingCode("k7q4 m2xb 9trd")).toBe("K7Q4-M2XB-9TRD")
  expect(pairingCode("K7Q4-M2XB-9TR")).toBeUndefined() // too short
  expect(pairingCode("UUUU-M2XB-9TRD")).toBeUndefined() // no U in the alphabet
})

test("the first owner: the server says it needs one, the invite needs a name and isn't spent without it", async () => {
  expect(await serverInfo(URL_, http)).toEqual({ mode: "server", needsOwner: true })
  const invite = { url: URL_, code: issueCode(a.db, { role: "owner" }).code }
  const secret = newSecretKey(random(48))
  expect(await failure(claim(invite, "Pixel", secret, http))).toBe("name_needed")
  const device = await claim(invite, "Pixel", secret, http, "Ana")
  expect(device).toMatchObject({ server: URL_, name: "Pixel", fingerprint })
  expect(Object.keys(publicJwk(secret))).toEqual(["kty", "crv", "x", "y"])
  expect(await serverInfo(URL_, http)).toEqual({ mode: "server", needsOwner: false })
  expect(await failure(claim(invite, "Pixel", secret, http, "Ana"))).toBe("code_invalid") // works once
})

test("a device's signed session is a bearer the server accepts; removed on the server, the phone is signed out", async () => {
  const owner = (a.db.query("SELECT userId FROM auth_members LIMIT 1").get() as { userId: string }).userId
  const device = await claim({ url: URL_, code: issueCode(a.db, { personId: owner }).code }, "iPhone", newSecretKey(random(48)), http)
  const session = await openSession(device, http, nonce())
  const bearer = { authorization: `Bearer ${session.token}` }
  expect(session.expiresAt).toBeGreaterThan(Date.now())

  const listed = await http(`${URL_}/api/devices`, { method: "GET", headers: bearer })
  expect(listed.status).toBe(200)
  expect(((await listed.json()) as { devices: Array<{ id: string }> }).devices.map((d) => d.id)).toContain(device.deviceId)

  // The same device asks for a code for another device of the person: the answer's QR names this server's key.
  const qrCode = async () => {
    const timestamp = Date.now()
    const n = nonce()
    const made = await http(`${URL_}/api/devices/${device.deviceId}/pair`, {
      method: "POST",
      headers: { ...bearer, "content-type": "application/json" },
      body: JSON.stringify({ timestamp, nonce: n, signature: signText(device.secretKey, `${device.deviceId}.pair.${timestamp}.${n}`) })
    })
    return parsePairing(((await made.json()) as { qr: string }).qr)!
  }
  const qr = await qrCode()
  expect(qr).toMatchObject({ url: URL_, fp: fingerprint })
  expect(await claim(qr, "Tablet", newSecretKey(random(48)), http)).toMatchObject({ fingerprint })
  // A QR naming another key: refused and nothing kept (the server spent the code on the claim, so it's gone too).
  const other = await qrCode()
  expect(await failure(claim({ ...other, fp: "a".repeat(43) }, "Tablet", newSecretKey(random(48)), http))).toBe("wrong_server")

  expect((await http(`${URL_}/api/devices/${device.deviceId}`, { method: "DELETE", headers: bearer })).status).toBe(200)
  expect(await failure(openSession(device, http, nonce()))).toBe("signed_out")
})

test("not a Zorel server, or no answer at all: said before any code is spent", async () => {
  const page: Fetch = async () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } })
  const down: Fetch = async () => {
    throw new TypeError("Network request failed")
  }
  expect(await failure(serverInfo("https://example.com", page))).toBe("not_a_server")
  expect(await failure(serverInfo(URL_, down))).toBe("unreachable")
  expect(parsePairing("not json")).toBeUndefined()
  expect(parsePairing(JSON.stringify({ v: 1, url: "http://192.168.0.5", code: "K7Q4-M2XB-9TRD", fp: "a".repeat(43) }))).toBeUndefined()
})
