// The phone's half of device pairing (spec 021 M1; the server's half is apps/server/src/devices.ts, spec 014 M4).
// The QR carries {url, code, fp}: the server's address, a one-time code and the fingerprint of the server's identity
// key. The phone makes its own P-256 key, claims the code with the public half and checks the answer was signed by
// the key the QR named, so a QR pointing at something in between fails here. It then asks for one-hour sessions by
// signing "<deviceId>.session.<timestamp>.<nonce>"; the server answers "not active" until the person confirms it.
import { p256 } from "@noble/curves/nist.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { Result } from "effect"
import { Base64Url } from "effect/encoding"

export type Pairing = { readonly url: string; readonly code: string; readonly fp: string }
// What the phone keeps (in the system keychain, see device-store.ts). The secret never leaves the phone.
export type Device = { readonly server: string; readonly deviceId: string; readonly name: string; readonly fingerprint: string; readonly secretKey: string }
export type Session = { readonly token: string; readonly expiresAt: number }
export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<Response>
export type PairingErrorCode = "code_invalid" | "too_many" | "wrong_server" | "unreachable" | "refused"
export class PairingError extends Error {
  constructor(readonly code: PairingErrorCode) {
    super(code)
  }
}

const B64U = /^[A-Za-z0-9_-]+$/
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"])
const enc = new TextEncoder()
const b64u = (bytes: Uint8Array) => Base64Url.encode(bytes)
const unb64u = (text: string) => Result.getOrThrow(Base64Url.decode(text))

// Only HTTPS, or plain HTTP on this very machine (a simulator next to the server): the desktop app's rule (spec 017).
export function serverOrigin(text: string): string | undefined {
  try {
    const u = new URL(text)
    return u.protocol === "https:" || (u.protocol === "http:" && LOOPBACK.has(u.hostname)) ? u.origin : undefined
  } catch {
    return undefined
  }
}

// The QR's text (or the same text pasted). Anything else is refused before a request is made.
export function parsePairing(text: string): Pairing | undefined {
  let raw: unknown
  try {
    raw = JSON.parse(text.trim())
  } catch {
    return undefined
  }
  if (!raw || typeof raw !== "object") return undefined
  const { v, url, code, fp } = raw as Record<string, unknown>
  const origin = typeof url === "string" ? serverOrigin(url) : undefined
  if (v !== 1 || !origin || typeof code !== "string" || typeof fp !== "string") return undefined
  // 128-bit code and SHA-256 fingerprint, both base64url (devices.ts).
  if (code.length !== 22 || fp.length !== 43 || !B64U.test(code) || !B64U.test(fp)) return undefined
  return { url: origin, code, fp }
}

// ---------- keys ----------

// A new secret key from 48 random bytes (the caller's source: expo-crypto on the phone, WebCrypto in tests).
export const newSecretKey = (seed: Uint8Array) => b64u(p256.utils.randomSecretKey(seed))

export function publicJwk(secretKey: string) {
  const point = p256.getPublicKey(unb64u(secretKey), false) // 0x04 || x || y
  return { kty: "EC", crv: "P-256", x: b64u(point.slice(1, 33)), y: b64u(point.slice(33)) } as const
}

// ECDSA P-256 over SHA-256, raw r||s: what WebCrypto's verify takes on the server.
export const signText = (secretKey: string, text: string) => b64u(p256.sign(enc.encode(text), unb64u(secretKey)))

const pointOf = (jwk: { x: string; y: string }) => new Uint8Array([4, ...unb64u(jwk.x), ...unb64u(jwk.y)])
// DER header of a P-256 SubjectPublicKeyInfo with an uncompressed point; the fingerprint is SHA-256 of the whole.
const SPKI_P256 = Uint8Array.from([0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00])
export const fingerprintOf = (jwk: { x: string; y: string }) => b64u(sha256(new Uint8Array([...SPKI_P256, ...pointOf(jwk)])))
const hashOf = (text: string) => b64u(sha256(enc.encode(text)))

const post = async (http: Fetch, url: string, body: unknown) => {
  try {
    return await http(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  } catch {
    throw new PairingError("unreachable")
  }
}

// ---------- protocol ----------

export async function claim(p: Pairing, name: string, secretKey: string, http: Fetch): Promise<Device> {
  const jwk = publicJwk(secretKey)
  const res = await post(http, `${p.url}/api/devices/claim`, { code: p.code, name, publicKey: jwk })
  if (!res.ok) throw new PairingError(res.status === 404 ? "code_invalid" : res.status === 429 ? "too_many" : "refused")
  const body = (await res.json()) as { deviceId?: unknown; server?: { publicKey?: { x?: unknown; y?: unknown }; signature?: unknown } }
  const key = body.server?.publicKey
  const signature = body.server?.signature
  if (typeof body.deviceId !== "string" || typeof key?.x !== "string" || typeof key.y !== "string" || typeof signature !== "string") throw new PairingError("wrong_server")
  const server = { x: key.x, y: key.y }
  // The answer must come from the server the QR named: its key has the QR's fingerprint and it signed this claim
  // (the device id and a hash of our public key, as the server stored it).
  const stored = JSON.stringify({ kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y })
  const signed = (() => {
    try {
      return p256.verify(unb64u(signature), enc.encode(`${body.deviceId}.${hashOf(stored)}`), pointOf(server), { lowS: false })
    } catch {
      return false
    }
  })()
  if (fingerprintOf(server) !== p.fp || !signed) throw new PairingError("wrong_server")
  return { server: p.url, deviceId: body.deviceId, name, fingerprint: p.fp, secretKey }
}

// A one-hour session, or "waiting" while nobody has confirmed this phone yet (a removed phone answers the same).
export async function openSession(d: Device, http: Fetch, nonce: string, now = Date.now()): Promise<Session | "waiting"> {
  const signature = signText(d.secretKey, `${d.deviceId}.session.${now}.${nonce}`)
  const res = await post(http, `${d.server}/api/devices/${d.deviceId}/session`, { timestamp: now, nonce, signature })
  if (res.ok) {
    const body = (await res.json()) as { token?: unknown; expiresAt?: unknown }
    if (typeof body.token === "string" && typeof body.expiresAt === "number") return { token: body.token, expiresAt: body.expiresAt }
    throw new PairingError("refused")
  }
  const error = ((await res.json().catch(() => ({}))) as { error?: unknown }).error
  if (res.status === 403 && error === "device_not_active") return "waiting"
  throw new PairingError("refused")
}
