// The phone's half of device pairing (spec 021 M1; the server's half is apps/server/src/devices/devices.ts and pairing.ts).
// A team server signs people in only with one-time codes (ca0fefc): the person types the server's address and a code
// shown as XXXX-XXXX-XXXX. It is an invite (then their name goes with it: the claim makes the person), one an admin
// made for a lost device, one `zorel-server pair` printed, or one another of their devices made. That last one also
// comes as a QR {v: 1, url, code, fp} with the fingerprint of the server's identity key.
// The phone makes its own P-256 key, claims the code with the public half and checks that the answer was signed by
// the server's identity key. From a QR, it must also be the key the QR named, so a QR pointing at something in
// between fails here. A typed code has no fingerprint: HTTPS vouches for the address and the phone keeps the key's
// fingerprint from then on. The device is active at once. It asks for one-hour sessions by signing
// "<deviceId>.session.<timestamp>.<nonce>"; a device removed on the server answers "device_not_active".
import { p256 } from "@noble/curves/nist.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { RouteError, ServerInfo } from "@zorel/contracts/routes"
import { Option, Result, Schema } from "effect"
import { Base64Url } from "effect/encoding"

export type Pairing = { readonly url: string; readonly code: string; readonly fp?: string | undefined }
// What the phone keeps (in the system keychain, see device-store.ts). The secret never leaves the phone. `team`: the
// team's name when its admin set one (ServerInfo.name), `person`: the name an invite was claimed with; for the screens.
export type Device = {
  readonly server: string
  readonly deviceId: string
  readonly name: string
  readonly fingerprint: string
  readonly secretKey: string
  readonly team?: string | undefined
  readonly person?: string | undefined
}
export type Session = { readonly token: string; readonly expiresAt: number }
export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<Response>
// clock: the server refused the session's signature, most often because the phone's clock is off (it allows ±2 min).
export type PairingErrorCode = "not_a_server" | "code_invalid" | "name_needed" | "too_many" | "wrong_server" | "unreachable" | "refused" | "signed_out" | "clock"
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

// What the server answers (devices.ts). Anything else is not the server the person meant.
const Point = Schema.Struct({ x: Schema.String, y: Schema.String })
const Claimed = Schema.Struct({ deviceId: Schema.String, server: Schema.Struct({ publicKey: Point, signature: Schema.String }) })
const Opened = Schema.Struct({ token: Schema.String, expiresAt: Schema.Number })
const Qr = Schema.Struct({ v: Schema.Literal(1), url: Schema.String, code: Schema.String, fp: Schema.String })
const decodeInfo = Schema.decodeUnknownOption(ServerInfo)
const decodeClaimed = Schema.decodeUnknownOption(Claimed)
const decodeOpened = Schema.decodeUnknownOption(Opened)
const decodeError = Schema.decodeUnknownOption(RouteError)
const decodeQr = Schema.decodeUnknownOption(Qr)

// ---------- what the person types ----------

// The server's address: HTTPS (assumed when no scheme is typed), or plain HTTP on this very machine (a simulator next
// to the server), the desktop app's rule (spec 017).
export function serverOrigin(text: string): string | undefined {
  const typed = text.trim()
  if (!typed) return undefined
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`)
    // A desktop or relay address keeps its path (https://<host>/s/<server id>). Plain http is allowed to one only on this
    // network (a private address), where the desktop serves its sealed endpoints (specs/021-mobile-app/relay.md).
    if (/^\/s\/[\w-]+\/?$/.test(u.pathname)) {
      const onThisNetwork = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.)/.test(u.hostname) || u.hostname === "localhost"
      return u.protocol === "https:" || (u.protocol === "http:" && onThisNetwork) ? `${u.origin}${u.pathname.replace(/\/$/, "")}` : undefined
    }
    return u.protocol === "https:" || (u.protocol === "http:" && LOOPBACK.has(u.hostname)) ? u.origin : undefined
  } catch {
    return undefined
  }
}

// A code as the server compares it (pairing.ts codeKey): case, spaces and dashes don't matter, i/l read as 1, o as 0.
export const codeKey = (typed: string) =>
  typed
    .toUpperCase()
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0")
    .replace(/[^0-9A-Z]/g, "")
// Twelve characters of Crockford base32 (no I, L, O or U), shown as XXXX-XXXX-XXXX; anything else is a typo.
const CODE = /^[0-9A-HJKMNP-TV-Z]{12}$/
export function pairingCode(typed: string): string | undefined {
  const key = codeKey(typed)
  return CODE.test(key) ? `${key.slice(0, 4)}-${key.slice(4, 8)}-${key.slice(8)}` : undefined
}

// A QR's text (POST /api/devices/:id/pair answers it next to the code). Anything else is refused before a request.
export function parsePairing(text: string): Pairing | undefined {
  let raw: unknown
  try {
    raw = JSON.parse(text.trim())
  } catch {
    return undefined
  }
  const qr = Option.getOrUndefined(decodeQr(raw))
  const url = qr && serverOrigin(qr.url)
  const code = qr && pairingCode(qr.code)
  // SHA-256 fingerprint, base64url (devices.ts).
  if (!qr || !url || !code || qr.fp.length !== 43 || !B64U.test(qr.fp)) return undefined
  return { url, code, fp: qr.fp }
}

// An invite as a link (zorel://pair?url=<address>&code=<code>, optionally &fp=<fingerprint>): what the desktop's
// "send the invite" makes, so a tap opens the app filled in. The same checks as a QR or a typed code.
// Read by hand: React Native's URL has no full searchParams.
export function parseInviteLink(link: string): Pairing | undefined {
  const query = /^zorel:\/\/pair\/?\?(.*)$/i.exec(link.trim())?.[1]
  if (query === undefined) return undefined
  const params = new Map<string, string>()
  for (const part of query.split("&")) {
    const [key, value = ""] = part.split("=")
    try {
      if (key) params.set(decodeURIComponent(key), decodeURIComponent(value.replace(/\+/g, " ")))
    } catch {
      return undefined // a broken %-escape
    }
  }
  const url = serverOrigin(params.get("url") ?? "")
  const code = pairingCode(params.get("code") ?? "")
  const fp = params.get("fp")
  if (!url || !code || (fp !== undefined && (fp.length !== 43 || !B64U.test(fp)))) return undefined
  return { url, code, fp }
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

// FR-005: a request never follows a redirect to another origin. `redirect: "error"` where the platform honours it;
// otherwise the answer's own URL must be on the origin asked.
export const sameOriginFetch =
  (base: typeof fetch): typeof fetch =>
  async (input, init) => {
    const asked = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
    const res = await base(input, { ...init, redirect: "error" })
    if (res.url && new URL(res.url).origin !== new URL(asked).origin) throw new TypeError("zorel: refused a redirect to another origin")
    return res
  }

// ---------- protocol ----------

const call = async (http: Fetch, url: string, init: Parameters<Fetch>[1]) => {
  try {
    return await http(url, init)
  } catch {
    throw new PairingError("unreachable")
  }
}
const post = (http: Fetch, url: string, body: unknown) => call(http, url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
const json = (res: Response): Promise<unknown> => res.json().catch(() => undefined)
const errorOf = async (res: Response) => Option.getOrUndefined(decodeError(await json(res)))?.error

// GET /api/server: only a team server answers it (a local one answers the web app, another site something else), and
// says whether it still waits for its first owner (then the code is an invite and needs the person's name).
export async function serverInfo(origin: string, http: Fetch): Promise<ServerInfo> {
  const res = await call(http, `${origin}/api/server`, { method: "GET", headers: { accept: "application/json" } })
  const info = res.ok ? Option.getOrUndefined(decodeInfo(await json(res))) : undefined
  if (!info) throw new PairingError("not_a_server")
  return info
}

// Claims the code with this phone's key. `person` is the name an invite makes the person with; without it an invite
// answers "name_needed" and the code is not spent.
export async function claim(p: Pairing, name: string, secretKey: string, http: Fetch, person?: string, installationId?: string): Promise<Device> {
  const jwk = publicJwk(secretKey)
  const res = await post(http, `${p.url}/api/devices/claim`, { code: p.code, name, kind: "phone", person: person?.trim() || undefined, publicKey: jwk, installationId })
  if (!res.ok) {
    const error = await errorOf(res)
    throw new PairingError(res.status === 400 && error === "name_needed" ? "name_needed" : res.status === 404 ? "code_invalid" : res.status === 429 ? "too_many" : "refused")
  }
  const body = Option.getOrUndefined(decodeClaimed(await json(res)))
  if (!body) throw new PairingError("wrong_server")
  const server = body.server.publicKey
  // The server signed this claim (the device id and a hash of our public key, as it stored it) with its identity key.
  const stored = JSON.stringify({ kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y })
  const signed = (() => {
    try {
      return p256.verify(unb64u(body.server.signature), enc.encode(`${body.deviceId}.${hashOf(stored)}`), pointOf(server), { lowS: false })
    } catch {
      return false
    }
  })()
  const fingerprint = fingerprintOf(server)
  if (!signed || (p.fp !== undefined && fingerprint !== p.fp)) throw new PairingError("wrong_server")
  return { server: p.url, deviceId: body.deviceId, name, fingerprint, secretKey }
}

// A one-hour session. A device removed on the server (by the person or an admin), or whose person left the team,
// answers "device_not_active": this pairing is over ("signed_out").
export async function openSession(d: Device, http: Fetch, nonce: string, now = Date.now()): Promise<Session> {
  const signature = signText(d.secretKey, `${d.deviceId}.session.${now}.${nonce}`)
  const res = await post(http, `${d.server}/api/devices/${d.deviceId}/session`, { timestamp: now, nonce, signature })
  if (res.ok) {
    const session = Option.getOrUndefined(decodeOpened(await json(res)))
    if (session) return session
    throw new PairingError("refused")
  }
  const error = res.status === 403 ? await errorOf(res) : undefined
  if (error === "device_not_active") throw new PairingError("signed_out")
  throw new PairingError(error === "bad_signature" ? "clock" : "refused")
}

// Approves or declines a card from this phone (M3, after the biometric check): this device's signature over
// "<deviceId>.approve.<approvalId>.<outcome>.<timestamp>.<nonce>", sent with its session. With a `reason` (a
// question's answer, or why it's declined; up to 2,000 characters) the text is
// "<deviceId>.approve-reason.<approvalId>.<outcome>.<reasonSha256>.<timestamp>.<nonce>"; with `overrides` (the edits of the
// proposed agents, as JSON) "approve-edit" and their hash in the same places. "gone": the card was decided
// elsewhere, expired, or isn't in a chat this person sees (the server answers those alike). A refused signature is
// most often the phone's clock (the server allows ±2 min).
export async function decideApproval(
  d: Device, session: Session, approvalId: string, outcome: "approved" | "denied", http: Fetch, nonce: string, now = Date.now(), reason?: string, actionHash?: string | null, overrides?: string
): Promise<"done" | "gone"> {
  const text =
    overrides !== undefined
      ? `${d.deviceId}.approve-edit.${approvalId}.${outcome}.${hashOf(overrides)}.${now}.${nonce}`
      : reason === undefined
      ? `${d.deviceId}.approve.${approvalId}.${outcome}.${now}.${nonce}`
      : `${d.deviceId}.approve-reason.${approvalId}.${outcome}.${hashOf(reason)}.${now}.${nonce}`
  const signature = signText(d.secretKey, text)
  const res = await call(http, `${d.server}/api/devices/${d.deviceId}/approve`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${session.token}` },
    body: JSON.stringify({ approvalId, outcome, timestamp: now, nonce, signature, ...(reason !== undefined && { reason }), ...(actionHash && { actionHash }), ...(overrides !== undefined && { overrides }) })
  })
  if (res.ok) return "done"
  if (res.status === 404) return "gone"
  throw new PairingError(res.status === 401 ? "signed_out" : "refused")
}
