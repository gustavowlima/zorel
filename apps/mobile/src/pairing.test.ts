// The phone's pairing against the server's own crypto (apps/server/src/devices.ts): the server identity signs claims
// the phone must accept, and the phone's signatures must pass the server's verifyDevice.
import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { serverIdentity, verifyDevice } from "../../server/src/devices.ts"
import { claim, type Fetch, newSecretKey, openSession, PairingError, parsePairing, publicJwk } from "./pairing.ts"

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))
const code = Buffer.from(random(16)).toString("base64url")
const hashOf = (s: string) => createHash("sha256").update(s).digest("base64url")

// A fake server answering claim and session the way devices.ts does, with a real identity key.
async function fakeServer(active: () => boolean) {
  const identity = await serverIdentity(undefined, async () => {})
  let publicKey = ""
  const http: Fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    if (url.endsWith("/api/devices/claim")) {
      if (body.code !== code) return Response.json({ error: "code_invalid" }, { status: 404 })
      publicKey = JSON.stringify({ kty: "EC", crv: "P-256", x: body.publicKey.x, y: body.publicKey.y })
      const signature = await identity.sign(`dev-1.${hashOf(publicKey)}`)
      return Response.json({ deviceId: "dev-1", state: "waiting", server: { publicKey: identity.publicJwk, fingerprint: identity.fingerprint, signature } })
    }
    if (!active()) return Response.json({ error: "device_not_active" }, { status: 403 })
    const ok = await verifyDevice(publicKey, `dev-1.session.${body.timestamp}.${body.nonce}`, body.signature)
    return ok ? Response.json({ token: "t1", expiresAt: 1 }) : Response.json({ error: "bad_signature" }, { status: 403 })
  }
  return { identity, http }
}

test("the QR's text: only HTTPS (or loopback HTTP), a 128-bit code and a SHA-256 fingerprint", () => {
  const fp = "a".repeat(43)
  const qr = (o: Record<string, unknown>) => JSON.stringify({ v: 1, url: "https://zorel.example.com/x", code, fp, ...o })
  expect(parsePairing(qr({}))).toEqual({ url: "https://zorel.example.com", code, fp })
  expect(parsePairing(qr({ url: "http://127.0.0.1:4317" }))?.url).toBe("http://127.0.0.1:4317")
  expect(parsePairing(qr({ url: "http://192.168.0.5" }))).toBeUndefined()
  expect(parsePairing(qr({ code: "short" }))).toBeUndefined()
  expect(parsePairing(qr({ v: 2 }))).toBeUndefined()
  expect(parsePairing("not json")).toBeUndefined()
})

test("claim checks the server's signature and fingerprint; sessions are signed and wait for confirmation", async () => {
  let confirmed = false
  const { identity, http } = await fakeServer(() => confirmed)
  const secret = newSecretKey(random(48))
  const device = await claim({ url: "https://z.example", code, fp: identity.fingerprint }, "Pixel", secret, http)
  expect(device).toMatchObject({ server: "https://z.example", deviceId: "dev-1", name: "Pixel" })
  expect(Object.keys(publicJwk(secret))).toEqual(["kty", "crv", "x", "y"])

  expect(await openSession(device, http, Buffer.from(random(18)).toString("base64url"))).toBe("waiting")
  confirmed = true
  expect(await openSession(device, http, Buffer.from(random(18)).toString("base64url"))).toEqual({ token: "t1", expiresAt: 1 })
})

test("a QR naming another server's key, or a used code, is refused", async () => {
  const { http } = await fakeServer(() => true)
  const other = await serverIdentity(undefined, async () => {})
  const secret = newSecretKey(random(48))
  const err = (p: Promise<unknown>) => p.then(() => "ok", (e: PairingError) => e.code)
  expect(await err(claim({ url: "https://z.example", code, fp: other.fingerprint }, "Pixel", secret, http))).toBe("wrong_server")
  expect(await err(claim({ url: "https://z.example", code: "x".repeat(22), fp: other.fingerprint }, "Pixel", secret, http))).toBe("code_invalid")
})
