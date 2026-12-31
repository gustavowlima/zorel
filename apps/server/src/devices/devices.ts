// Devices (spec 014 M4; the phone app is spec 016): the only way in. Each holds its own P-256 key and the server keeps
// the public half. A one-time code (pairing.ts) brings a device in: an invite (a new person, named on claiming), one
// an existing device of the person asked for by signing, or one `zorel-server pair` printed on the server. The device
// claims the code with its public key and gets the claim back signed by the server's identity key (so it knows it
// reached that server). Then it asks for sessions by signing a challenge: each lasts an hour, and approvals from a
// device need its signature too. A revoked device never signs in again.
import type { Database } from "bun:sqlite"
import { SIGNATURE_HEADERS, signedRequestText } from "@zorel/contracts/capabilities"
import { createHash } from "node:crypto"
import { AgentOverride } from "@zorel/contracts/events"
import { Effect, Layer, Option, Schema } from "effect"
import { HttpRouter, type HttpServerRequest, HttpServerResponse } from "effect/http"
import { addPerson, auditRaw, personOf, roleOf, SESSION_MS, startSession, type ZorelAuth } from "#server/server-mode/auth"
import { pathId } from "#server/http/path-id"
import { hashOf } from "#server/memory/page-files"
import { clip, issueCode, pairingOffer, peekCode, useCode } from "./pairing"
import { replaceInstall } from "./relay-devices"
import { Store } from "#server/db"
import { ENDED, LiveSessions } from "#server/server-mode/live-sessions"
import { Runtime } from "#server/runtime"
import { decidable } from "#server/access/visibility"
import type { ServerMode } from "#server/server-mode/server-mode"

const SKEW_MS = 2 * 60 * 1000 // a signed request's time may be this far from the server's
const MAX_REASON = 2000 // an approval's reason or a question's answer, as the socket's decide takes it
const MAX_OVERRIDES = 100_000 // the edits of a proposed crew, each agent's instructions included (up to 8,000 characters)
const decodeOverrides = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(AgentOverride)))
const ECDSA = { name: "ECDSA", namedCurve: "P-256" } as const
const SIGN = { name: "ECDSA", hash: "SHA-256" } as const
const b64u = (bytes: ArrayBuffer | Uint8Array) => Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString("base64url")

// The vault entry that holds the server's identity key (main.ts makes it; `zorel-server pair` reads it for the link).
export const SERVER_KEY = "server-identity-key"

// The server's identity: a P-256 key kept in the vault, made once. Its fingerprint (SHA-256 of the public key, SPKI)
// goes in every pairing QR.
export const serverIdentity = Effect.fn("devices.serverIdentity")(function* (stored: string | undefined, save: (jwk: string) => Effect.Effect<void>) {
  const made = Effect.promise(async () => crypto.subtle.exportKey("jwk", (await crypto.subtle.generateKey(ECDSA, true, ["sign", "verify"])).privateKey))
  const jwk = stored ? (JSON.parse(stored) as JsonWebKey) : yield* Effect.tap(made, (key) => save(JSON.stringify(key)))
  const { d: _d, ...pub } = jwk
  const [privateKey, spki] = yield* Effect.all([
    Effect.promise(() => crypto.subtle.importKey("jwk", jwk, ECDSA, false, ["sign"])),
    Effect.promise(async () => crypto.subtle.exportKey("spki", await crypto.subtle.importKey("jwk", { ...pub, key_ops: ["verify"] }, ECDSA, true, ["verify"])))
  ])
  return {
    publicJwk: { kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y },
    fingerprint: b64u(createHash("sha256").update(new Uint8Array(spki)).digest()),
    sign: (text: string) => Effect.map(Effect.promise(() => crypto.subtle.sign(SIGN, privateKey, new TextEncoder().encode(text))), b64u)
  }
})
export type ServerIdentity = Effect.Success<ReturnType<typeof serverIdentity>>

// A device's signature over `text` with the public key it registered (JWK, P-256). Anything that doesn't read as a key
// or a signature is a wrong one.
export const verifyDevice = (publicKey: string, text: string, signature: string): Effect.Effect<boolean> =>
  Effect.tryPromise(async () => {
    const key = await crypto.subtle.importKey("jwk", JSON.parse(publicKey) as JsonWebKey, ECDSA, false, ["verify"])
    return crypto.subtle.verify(SIGN, key, Buffer.from(signature, "base64url"), new TextEncoder().encode(text))
  }).pipe(Effect.orElseSucceed(() => false))

// A signed request's freshness: its time near the server's, its nonce never seen before (kept for the skew window).
function replayGuard(now = () => Date.now()) {
  const seen = new Map<string, number>()
  return (timestamp: number, nonce: string) => {
    const at = now()
    for (const [n, t] of seen) if (at - t > 2 * SKEW_MS) seen.delete(n)
    if (!Number.isFinite(timestamp) || Math.abs(at - timestamp) > SKEW_MS || nonce.length < 16 || nonce.length > 100 || seen.has(nonce)) return false
    seen.set(nonce, at)
    return true
  }
}

type DeviceKind = "phone" | "computer" | "browser"
type DeviceRow = { id: string; person_id: string; name: string; kind: DeviceKind; public_key: string; state: "active" | "revoked"; created_at: number; used_at: number | null }
const deviceOf = (db: Database, id: string) => db.query("SELECT * FROM devices WHERE id = ?").get(id) as DeviceRow | null
export const deviceKindOf = (db: Database, id: string): "phone" | "computer" => (deviceOf(db, id)?.kind === "phone" ? "phone" : "computer") // a browser never gets here: it has no key-bound session

// The generic signature (packages/contracts capabilities.ts): any request a device sends may carry it in three headers,
// over the canonical text (device, method, path with query, SHA-256 of the body, time, one-use nonce). "absent" when
// it carries none; "invalid" for a wrong, stale or replayed one, or a device that isn't active.
export function requestSignatures(db: Database) {
  const fresh = replayGuard()
  return Effect.fnUntraced(function* (deviceId: string, method: string, path: string, headers: Readonly<Record<string, string | undefined>>, body: Uint8Array): Effect.fn.Return<"absent" | "valid" | "invalid"> {
    const signature = headers[SIGNATURE_HEADERS.signature]
    if (!signature) return "absent"
    const d = deviceOf(db, deviceId)
    const signedAt = Number(headers[SIGNATURE_HEADERS.signedAt])
    const nonce = headers[SIGNATURE_HEADERS.nonce] ?? ""
    if (d?.state !== "active") return "invalid"
    const text = signedRequestText({ deviceId, method, path, bodySha256: createHash("sha256").update(body).digest("base64url"), signedAt, nonce })
    // The nonce is spent only once the signature checks, so a forged request can't burn a real one.
    return (yield* verifyDevice(d.public_key, text, signature)) && fresh(signedAt, nonce) ? "valid" : "invalid"
  })
}
const reply = (body: unknown, status = 200) => HttpServerResponse.jsonUnsafe(body, { status })
const bodyOf = (req: HttpServerRequest.HttpServerRequest) => Effect.orElseSucceed(req.json, () => ({})) as Effect.Effect<Record<string, unknown>>
const lastPart = (req: HttpServerRequest.HttpServerRequest, back = 1) => pathId(req, -back)
// Claims: a few per minute per address, whatever the code (the code itself is 60 bits).
export const claimLimit = (max = 10) => {
  const hits = new Map<string, number[]>() // in the order of each address's last counted hit: the stale ones come first
  return (ip: string) => {
    const now = Date.now()
    const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000)
    if (recent.length >= max) return false // not kept: a flood of refused ones would grow without end
    recent.push(now)
    hits.delete(ip)
    hits.set(ip, recent)
    // A flood of addresses can't grow it either: past 10,000 the one longest quiet is forgotten.
    for (const [key, times] of hits) {
      if (hits.size <= 10_000 && now - times.at(-1)! < 60_000) break
      hits.delete(key)
    }
    return true
  }
}
// The client's address: the forwarded one only behind a proxy the server was told to trust.
export function peerOf(mode: ServerMode, req: HttpServerRequest.HttpServerRequest): string {
  const peer = Option.getOrUndefined(req.peerAddress)
  const forwarded = peer && mode.trustedProxies.includes(peer) ? (req.headers["x-forwarded-for"] as string | undefined)?.split(",").at(-1)?.trim() : undefined
  return forwarded || peer || "local"
}

export function deviceRoutes(mode: ServerMode, a: ZorelAuth, identity: ServerIdentity, live = new LiveSessions()) {
  const fresh = replayGuard()
  const limited = claimLimit()
  const signedIn = (req: HttpServerRequest.HttpServerRequest) => personOf(a, req.headers)
  // A code for another device of mine, asked by one of my active devices signing "<deviceId>.pair.<timestamp>.<nonce>":
  // a session alone (a stolen bearer) can't add devices. The new device starts active; the activity log has it.
  const Pair = HttpRouter.add("POST", "/api/devices/:id/pair", (req) =>
    Effect.gen(function* () {
      const me = yield* signedIn(req)
      const d = deviceOf(a.db, lastPart(req, 2))
      const body = yield* bodyOf(req)
      const timestamp = Number(body.timestamp)
      const nonce = typeof body.nonce === "string" ? body.nonce : ""
      const signature = typeof body.signature === "string" ? body.signature : ""
      if (!me || d?.state !== "active" || d.person_id !== me.id) return reply({ error: "not_allowed" }, 403)
      if (!(yield* verifyDevice(d.public_key, `${d.id}.pair.${timestamp}.${nonce}`, signature)) || !fresh(timestamp, nonce)) return reply({ error: "bad_signature" }, 403)
      const { code, expiresAt } = issueCode(a.db, { personId: me.id }, undefined, clip(body.name, 60))
      auditRaw(a.db, { action: "device.code_made", actorId: me.id, target: { type: "device", id: d.id, name: d.name } })
      return reply(pairingOffer({ code, expiresAt }, { url: mode.publicUrl.origin, fp: identity.fingerprint }))
    })
  )

  // Open: a device claims a code with its public key; the answer is signed by the server's identity key.
  const Claim = HttpRouter.add("POST", "/api/devices/claim", (req) =>
    Effect.gen(function* () {
      if (!limited(peerOf(mode, req))) return reply({ error: "too_many" }, 429)
      const body = yield* bodyOf(req)
      const code = typeof body.code === "string" ? body.code : ""
      const name = typeof body.name === "string" ? body.name.trim().slice(0, 60) : ""
      // What it is, as it says: a phone signs its sensitive requests (capabilities.ts); anything else counts as a computer.
      const kind: DeviceKind = body.kind === "phone" ? "phone" : "computer"
      const person = typeof body.person === "string" ? body.person.trim().slice(0, 80) : ""
      const jwk = body.publicKey as JsonWebKey | undefined
      if (!code || !name || jwk?.kty !== "EC" || jwk.crv !== "P-256" || typeof jwk.x !== "string" || typeof jwk.y !== "string" || "d" in jwk) return reply({ error: "invalid" }, 400)
      // An invite makes a person: their name first, before the code is spent.
      const peeked = peekCode(a.db, code)
      if (peeked?.role && !person) return reply({ error: "name_needed" }, 400)
      // Used at once, whatever happens next: a code works one time. So the rest runs to its end even if the app leaves:
      // the code is never spent with nobody in.
      return yield* Effect.uninterruptible(
        Effect.gen(function* () {
          const used = useCode(a.db, code)
          if (!used || (used.personId !== undefined && !roleOf(a, used.personId))) return reply({ error: "code_invalid" }, 404)
          const personId = used.role ? yield* addPerson(a, person, used.role) : used.personId
          if (used.role) auditRaw(a.db, { action: "team.joined", actorId: personId, target: { type: "person", id: personId, name: `${person} (${used.role})` } })
          const publicKey = JSON.stringify({ kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y })
          const id = crypto.randomUUID()
          const named = used.name ?? name
          const installationId = clip(body.installationId, 80) ?? null
          a.db.query("INSERT INTO devices (id, person_id, name, kind, public_key, state, created_at, installation_id) VALUES (?, ?, ?, ?, ?, 'active', ?, ?)").run(id, personId, named, kind, publicKey, Date.now(), installationId)
          auditRaw(a.db, { action: "device.paired", actorId: personId, target: { type: "device", id, name: named } })
          // A re-pair from the same install replaces the device it was: the older one is taken back, as Revoke does.
          for (const old of replaceInstall(a.db, personId, id, installationId ?? undefined)) {
            a.db.query("DELETE FROM auth_sessions WHERE userAgent = ?").run(`device:${old}`)
            live.end({ deviceId: old }, ENDED.removed)
          }
          const signature = yield* identity.sign(`${id}.${hashOf(publicKey)}`)
          return reply({ deviceId: id, state: "active", server: { publicKey: identity.publicJwk, fingerprint: identity.fingerprint, signature } })
        })
      )
    })
  )

  // The person's devices (an admin sees everyone's).
  const List = HttpRouter.add("GET", "/api/devices", (req) =>
    Effect.gen(function* () {
      const me = yield* signedIn(req)
      if (!me) return reply({ error: "signed_out" }, 401)
      const rows = (me.role === "member" ? a.db.query("SELECT * FROM devices WHERE person_id = ? AND state != 'revoked' ORDER BY created_at").all(me.id) : a.db.query("SELECT * FROM devices WHERE state != 'revoked' ORDER BY created_at").all()) as DeviceRow[]
      return reply({ devices: rows.map((d) => ({ id: d.id, personId: d.person_id, name: d.name, kind: d.kind, state: d.state, createdAt: d.created_at, usedAt: d.used_at })) })
    })
  )

  // Rename (spec 037: a browser is named from its User-Agent, and the person may say better): the device's person, or an admin.
  const Rename = HttpRouter.add("PATCH", "/api/devices/:id", (req) =>
    Effect.gen(function* () {
      const me = yield* signedIn(req)
      if (!me) return reply({ error: "signed_out" }, 401)
      const d = deviceOf(a.db, lastPart(req))
      const name = clip((yield* bodyOf(req)).name, 60)
      if (!d || d.state === "revoked" || (d.person_id !== me.id && me.role === "member")) return reply({ error: "not_found" }, 404)
      if (!name) return reply({ error: "invalid" }, 400)
      a.db.query("UPDATE devices SET name = ? WHERE id = ?").run(name, d.id)
      auditRaw(a.db, { action: "device.renamed", actorId: me.id, target: { type: "device", id: d.id, name: `${d.name} → ${name}` } })
      return reply({ ok: true })
    })
  )

  // Revoke: the device's person, or an admin. Its session ends at once, and so do the sockets it has open.
  const Revoke = HttpRouter.add("DELETE", "/api/devices/:id", (req) =>
    Effect.gen(function* () {
      const me = yield* signedIn(req)
      if (!me) return reply({ error: "signed_out" }, 401)
      const d = deviceOf(a.db, lastPart(req))
      if (!d || d.state === "revoked" || (d.person_id !== me.id && me.role === "member")) return reply({ error: "not_found" }, 404)
      a.db.query("UPDATE devices SET state = 'revoked' WHERE id = ?").run(d.id)
      a.db.query("DELETE FROM auth_sessions WHERE userAgent = ? OR userAgent = ?").run(`device:${d.id}`, `web:${d.id}`) // a browser's session is its device
      live.end({ deviceId: d.id }, ENDED.removed)
      auditRaw(a.db, { action: "device.revoked", actorId: me.id, target: { type: "device", id: d.id, name: d.name } })
      return reply({ ok: true })
    })
  )

  // Open: an active device signs "<deviceId>.session.<timestamp>.<nonce>" and gets a one-hour session (a bearer token).
  const Session = HttpRouter.add("POST", "/api/devices/:id/session", (req) =>
    Effect.gen(function* () {
      const d = deviceOf(a.db, lastPart(req, 2))
      const body = yield* bodyOf(req)
      const timestamp = Number(body.timestamp)
      const nonce = typeof body.nonce === "string" ? body.nonce : ""
      const signature = typeof body.signature === "string" ? body.signature : ""
      if (d?.state !== "active" || d.kind === "browser" || !roleOf(a, d.person_id)) return reply({ error: "device_not_active" }, 403) // a browser has no key to sign with
      if (!(yield* verifyDevice(d.public_key, `${d.id}.session.${timestamp}.${nonce}`, signature)) || !fresh(timestamp, nonce)) return reply({ error: "bad_signature" }, 403)
      const session = yield* startSession(a, d.person_id, { expiresAt: new Date(Date.now() + SESSION_MS), userAgent: `device:${d.id}` })
      a.db.query("UPDATE devices SET used_at = ? WHERE id = ?").run(Date.now(), d.id)
      return reply({ token: session.token, expiresAt: new Date(session.expiresAt).getTime() })
    })
  )

  // An approval from a device: signed "<deviceId>.approve.<approvalId>.<outcome>.<timestamp>.<nonce>" by its key, from
  // its own session. With a `reason` (an answer to a question, or why it's denied; up to 2,000 characters) the text is
  // "<deviceId>.approve-reason.<approvalId>.<outcome>.<reasonSha256>.<timestamp>.<nonce>", the hash base64url SHA-256
  // of the reason's UTF-8: the answer can't be swapped or dropped on the way (another label, so a signature for one
  // text never reads as the other). With `overrides` (what the person changed on the proposed agents before Create: the
  // JSON text of AgentOverride[]) it is "<deviceId>.approve-edit.<approvalId>.approved.<overridesSha256>.<timestamp>.<nonce>".
  // A server that doesn't know them refuses that signature, so an edit is never dropped in silence. The approval must still be pending and belong to a chat the person sees (checked
  // here, as the socket's decide does: the runtime decides any id it's given). Missing or not theirs, the same 404.
  const Approve = HttpRouter.add("POST", "/api/devices/:id/approve", (req) =>
    Effect.gen(function* () {
      const me = yield* signedIn(req)
      const d = deviceOf(a.db, lastPart(req, 2))
      const body = yield* bodyOf(req)
      const approvalId = typeof body.approvalId === "string" ? body.approvalId : ""
      const outcome = body.outcome === "approved" || body.outcome === "denied" ? body.outcome : undefined
      const timestamp = Number(body.timestamp)
      const nonce = typeof body.nonce === "string" ? body.nonce : ""
      const signature = typeof body.signature === "string" ? body.signature : ""
      const reason = typeof body.reason === "string" ? body.reason : undefined
      const edits = typeof body.overrides === "string" ? body.overrides : undefined
      const actionHash = typeof body.actionHash === "string" ? body.actionHash : undefined // not signed: it only refuses a stale card (spec 047)
      if (!me || !d || d.state !== "active" || d.person_id !== me.id || !outcome) return reply({ error: "not_allowed" }, 403)
      if ((body.reason !== undefined && reason === undefined) || (reason?.length ?? 0) > MAX_REASON) return reply({ error: "bad_reason" }, 400)
      const overrides = edits === undefined ? undefined : edits.length <= MAX_OVERRIDES ? Option.getOrUndefined(decodeOverrides(edits)) : undefined
      if (body.overrides !== undefined && (!overrides || outcome !== "approved" || reason !== undefined)) return reply({ error: "bad_overrides" }, 400)
      const text =
        edits !== undefined
          ? `${d.id}.approve-edit.${approvalId}.${outcome}.${createHash("sha256").update(edits, "utf8").digest("base64url")}.${timestamp}.${nonce}`
          : reason === undefined
          ? `${d.id}.approve.${approvalId}.${outcome}.${timestamp}.${nonce}`
          : `${d.id}.approve-reason.${approvalId}.${outcome}.${createHash("sha256").update(reason, "utf8").digest("base64url")}.${timestamp}.${nonce}`
      if (!(yield* verifyDevice(d.public_key, text, signature)) || !fresh(timestamp, nonce)) return reply({ error: "bad_signature" }, 403)
      const store = yield* Store
      if (!(yield* decidable(me, approvalId))) return reply({ error: "not_found" }, 404)
      const runtime = yield* Runtime
      const done = yield* runtime.decide(approvalId, outcome, reason, overrides, actionHash, me.id).pipe(Effect.as(true), Effect.catchTags({ ApprovalNotFound: () => Effect.succeed(false), AdminsOnly: () => Effect.succeed("admins_only" as const) }))
      if (done === "admins_only") return reply({ error: done }, 403)
      if (done) yield* store.setApprovalDecider(approvalId, me.id)
      if (done) auditRaw(a.db, { action: "device.approved", actorId: me.id, target: { type: "approval", id: approvalId, name: `${d.name}: ${outcome}` } })
      return done ? reply({ ok: true }) : reply({ error: "not_found" }, 404)
    })
  )

  return Layer.mergeAll(Pair, Claim, List, Rename, Revoke, Session, Approve)
}
