// The phone's pairing against the server's real front door (apps/server/src/server-mode/server-routes.ts, devices.ts) on a
// temporary database: codes made by the server's own pairing.ts, every request through the same guard a phone meets
// (no cookie, no Origin). A change on either side that breaks the phone fails here, not on someone's phone.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { sha256 } from "@noble/hashes/sha2.js"
import { Context, Effect, Exit, Layer, Scope } from "effect"
import { Base64Url } from "effect/encoding"
import { HttpRouter } from "effect/http"
import { makeAuth, migrateAuth, type ZorelAuth } from "../../server/src/server-mode/auth"
import { type Repository, Store } from "../../server/src/db"
import { serverIdentity } from "../../server/src/devices/devices"
import { codeKey as serverCodeKey, issueCode } from "../../server/src/devices/pairing"
import { Runtime } from "../../server/src/runtime"
import { serverModeFrom } from "../../server/src/server-mode/server-mode"
import { serverRoutes } from "../../server/src/server-mode/server-routes"
import { needsSignature, signedHeaders } from "./signing"
import { claim, codeKey, decideApproval, type Fetch, newSecretKey, openSession, type PairingError, pairingCode, parseInviteLink, parsePairing, publicJwk, sameOriginFetch, serverInfo, serverOrigin, signText } from "./pairing"

const URL_ = "https://z.example"
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))
const nonce = () => Buffer.from(random(18)).toString("base64url")
const failure = (p: Promise<unknown>) => p.then(() => "ok", (e: PairingError) => e.code)

const dir = mkdtempSync(join(tmpdir(), "zorel-mobile-"))
const scope = Scope.makeUnsafe()
let a: ZorelAuth
let http: Fetch
let fingerprint: string
let store: Repository
let dispose = async () => {}
// What the server's runtime was asked to decide: the route's checks are what's under test, not the runtime.
const decided: Array<ReadonlyArray<unknown>> = []
const FakeRuntime = Layer.succeed(Runtime, {
  decide: (id: string, outcome: string, reason?: string, overrides?: unknown) => Effect.sync(() => void decided.push([id, outcome, ...(reason === undefined ? [] : [reason]), ...(overrides === undefined ? [] : [overrides])]))
} as unknown as Runtime["Service"])

beforeAll(async () => {
  const dbPath = join(dir, "zorel.db")
  const mode = serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: URL_, ZOREL_LISTEN: "127.0.0.1:4317" })!
  a = makeAuth({ dbPath, secret: "t".repeat(43), mode })
  const identity = await Effect.runPromise(serverIdentity(undefined, () => Effect.void))
  await Effect.runPromise(migrateAuth(a))
  // What the routes ask for on each request: the store (the server's tables, migrated here) and the runtime, which
  // only an approval reaches.
  const services = await Effect.runPromise(Layer.buildWithScope(Layer.mergeAll(Store.layer(dbPath), FakeRuntime), scope))
  store = Context.get(services, Store)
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

test("an invite link opens the app filled in, with the same checks as a typed code", () => {
  expect(parseInviteLink("zorel://pair?url=zorel.example.com&code=k7q4%20m2xb%209trd")).toEqual({ url: "https://zorel.example.com", code: "K7Q4-M2XB-9TRD", fp: undefined })
  expect(parseInviteLink(`zorel://pair/?url=https%3A%2F%2Fz.example&code=K7Q4-M2XB-9TRD&fp=${"a".repeat(43)}`)).toEqual({ url: URL_, code: "K7Q4-M2XB-9TRD", fp: "a".repeat(43) })
  expect(parseInviteLink("zorel://pair?url=http%3A%2F%2F192.168.0.5&code=K7Q4-M2XB-9TRD")).toBeUndefined() // plain HTTP off this machine
  expect(parseInviteLink("zorel://pair?url=z.example&code=K7Q4")).toBeUndefined()
  expect(parseInviteLink("zorel://pair?url=z.example&code=K7Q4-M2XB-9TRD&fp=short")).toBeUndefined()
  expect(parseInviteLink("https://z.example/pair?url=z.example&code=K7Q4-M2XB-9TRD")).toBeUndefined()
  expect(parseInviteLink("zorel://pair?url=%E0%A4%A&code=K7Q4-M2XB-9TRD")).toBeUndefined()
})

test("FR-005: no request follows a redirect to another origin", async () => {
  const answer = (url: string) => Object.defineProperty(new Response("{}"), "url", { value: url })
  const asked: Array<RequestInit | undefined> = []
  const base = (to: string) => (async (_input: unknown, init?: RequestInit) => {
    asked.push(init)
    return answer(to)
  }) as unknown as typeof fetch
  expect((await sameOriginFetch(base(`${URL_}/api/chats`))(`${URL_}/api/chats`, { method: "GET" })).ok).toBe(true)
  expect(asked[0]?.redirect).toBe("error")
  await expect(sameOriginFetch(base("https://evil.example/api/chats"))(`${URL_}/api/chats`)).rejects.toThrow("another origin")
  expect((await sameOriginFetch(base(""))(`${URL_}/api/chats`)).ok).toBe(true) // no final URL to compare (a test server)
})

test("the first owner: the server says it needs one, the invite needs a name and isn't spent without it", async () => {
  expect(await serverInfo(URL_, http)).toEqual({ mode: "server", needsOwner: true, fingerprint })
  const invite = { url: URL_, code: issueCode(a.db, { role: "owner" }).code }
  const secret = newSecretKey(random(48))
  expect(await failure(claim(invite, "Pixel", secret, http))).toBe("name_needed")
  const device = await claim(invite, "Pixel", secret, http, "Ana")
  expect(device).toMatchObject({ server: URL_, name: "Pixel", fingerprint })
  expect(Object.keys(publicJwk(secret))).toEqual(["kty", "crv", "x", "y"])
  expect(await serverInfo(URL_, http)).toEqual({ mode: "server", needsOwner: false, fingerprint })
  expect(await failure(claim(invite, "Pixel", secret, http, "Ana"))).toBe("code_invalid") // works once
})

test("a device's signed session is a bearer the server accepts; removed on the server, the phone is signed out", async () => {
  const owner = (a.db.query("SELECT userId FROM auth_members LIMIT 1").get() as { userId: string }).userId
  const device = await claim({ url: URL_, code: issueCode(a.db, { personId: owner }).code }, "iPhone", newSecretKey(random(48)), http)
  const session = await openSession(device, http, nonce())
  const bearer = { authorization: `Bearer ${session.token}` }
  expect(session.expiresAt).toBeGreaterThan(Date.now())
  // A phone whose clock is ten minutes off signs a time the server won't take: said as the clock, not "refused".
  expect(await failure(openSession(device, http, nonce(), Date.now() - 10 * 60_000))).toBe("clock")

  // The team's devices, read with that session: this one among them, a phone, active.
  const { devices: listed } = (await (await http(`${URL_}/api/devices`, { headers: bearer })).json()) as { devices: Array<{ id: string }> }
  expect(listed.find((d) => d.id === device.deviceId)).toMatchObject({ kind: "phone", state: "active", name: "iPhone" })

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

test("an approval signed by the phone after a code-only sign-in: decided once, only in a chat its person sees", async () => {
  const owner = (a.db.query("SELECT userId FROM auth_members WHERE role LIKE '%owner%' LIMIT 1").get() as { userId: string }).userId
  const phone = await claim({ url: URL_, code: issueCode(a.db, { personId: owner }).code }, "Pixel 9", newSecretKey(random(48)), http)
  const session = await openSession(phone, http, nonce())
  // A card in the owner's own chat, and one in someone else's private chat (an owner doesn't see those).
  const cardIn = (ownerId: string) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const chat = yield* store.createChat({ projectId: null, agentIds: [], model: "x/y", ownerId })
        const turn = yield* store.enqueueTurn({ chatId: chat.id, agentId: null, model: "x/y", clientId: null, depth: 0 })
        return yield* store.addApproval({ chatId: chat.id, turnId: turn.id, stepId: null, agentId: null, kind: "command", tool: "Bash", summary: "Run ls", args: "ls", cwd: null, alwaysKey: null, expiresAt: Date.now() + 60_000 })
      })
    )
  const mine = await cardIn(owner)
  const theirs = await cardIn("someone-else")

  expect(await decideApproval(phone, session, mine.id, "approved", http, nonce())).toBe("done")
  expect(decided).toEqual([[mine.id, "approved"]])
  expect(a.db.query("SELECT action FROM audit_events WHERE target_id = ?").get(mine.id)).toEqual({ action: "device.approved" })

  // Not theirs to see, or unknown: the same "gone", and the runtime is never asked.
  expect(await decideApproval(phone, session, theirs.id, "approved", http, nonce())).toBe("gone")
  expect(await decideApproval(phone, session, "no-such-card", "denied", http, nonce())).toBe("gone")
  expect(decided).toHaveLength(1)

  // What a stolen session or a copied request can't do.
  const body = (outcome: string, signedAs = outcome, n = nonce(), at = Date.now()) =>
    JSON.stringify({ approvalId: mine.id, outcome, timestamp: at, nonce: n, signature: signText(phone.secretKey, `${phone.deviceId}.approve.${mine.id}.${signedAs}.${at}.${n}`) })
  const send = (text: string, headers: Record<string, string> = { authorization: `Bearer ${session.token}` }) =>
    http(`${URL_}/api/devices/${phone.deviceId}/approve`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: text })
  expect((await send(body("denied", "approved"))).status).toBe(403) // the decision changed after signing
  const once = body("approved")
  expect((await send(once)).status).toBe(200)
  expect((await send(once)).status).toBe(403) // the same signed request again
  expect((await send(body("approved", "approved", nonce(), Date.now() - 5 * 60_000))).status).toBe(403) // too old
  expect((await send(body("approved"), {})).status).toBe(403) // a signature without the device's session
  expect(decided).toHaveLength(2)

  // Agents changed on the card before Create: the edits go with the decision, their hash inside the signed text.
  decided.length = 0
  const proposal = await cardIn(owner)
  const edits = JSON.stringify([{ name: "Lia", access: "ask" }, {}])
  expect(await decideApproval(phone, session, proposal.id, "approved", http, nonce(), Date.now(), undefined, undefined, edits)).toBe("done")
  expect(decided).toEqual([[proposal.id, "approved", [{ name: "Lia", access: "ask" }, {}]]])
  const edited = async (overrides: string, signedEdits = overrides, outcome = "approved", label = `approve-edit.${mine.id}.${outcome}.${Base64Url.encode(sha256(new TextEncoder().encode(signedEdits)))}`) => {
    const at = Date.now(), n = nonce()
    return (await send(JSON.stringify({ approvalId: mine.id, outcome, overrides, timestamp: at, nonce: n, signature: signText(phone.secretKey, `${phone.deviceId}.${label}.${at}.${n}`) }))).status
  }
  expect(await edited('[{"access":"full"}]', '[{"access":"ask"}]')).toBe(403) // the edits changed after signing
  expect(await edited('[{"access":"full"}]', "", "approved", `approve.${mine.id}.approved`)).toBe(403) // edits added to a plain approval
  expect(await edited('[{"access":"root"}]')).toBe(400) // not a valid agent
  expect(await edited("not json")).toBe(400)
  expect(await edited("[]", "[]", "denied")).toBe(400) // only an approval creates
  expect(decided).toHaveLength(1)

  // A question answered from the phone: the answer goes with the decision, its hash inside the signed text.
  decided.length = 0
  const question = await cardIn(owner)
  const answer = "Pode usar a conta da loja, não a pessoal. Obrigada! 🙂"
  expect(await decideApproval(phone, session, question.id, "approved", http, nonce(), Date.now(), answer)).toBe("done")
  expect(decided).toEqual([[question.id, "approved", answer]])
  const withReason = (reason: unknown, signedReason: string, n = nonce(), at = Date.now()) => {
    const hash = Base64Url.encode(sha256(new TextEncoder().encode(signedReason)))
    const signature = signText(phone.secretKey, `${phone.deviceId}.approve-reason.${mine.id}.approved.${hash}.${at}.${n}`)
    return JSON.stringify({ approvalId: mine.id, outcome: "approved", reason, timestamp: at, nonce: n, signature })
  }
  expect((await send(withReason("Use a conta pessoal", answer))).status).toBe(403) // the answer swapped after signing
  // The answer dropped: the signature over the text with it doesn't stand for the text without it.
  const dropped = JSON.parse(withReason(answer, answer)) as Record<string, unknown>
  delete dropped.reason
  expect((await send(JSON.stringify(dropped))).status).toBe(403)
  expect((await send(withReason("x".repeat(2001), "x".repeat(2001)))).status).toBe(400) // past 2,000 characters
  expect((await send(withReason(42, "42"))).status).toBe(400) // not text
  expect(decided).toHaveLength(1)
})

test("the team's name: an admin gives it, the phone reads it before connecting; a member can't change it", async () => {
  const owner = (a.db.query("SELECT userId FROM auth_members WHERE role LIKE '%owner%' LIMIT 1").get() as { userId: string }).userId
  const ownerPhone = await claim({ url: URL_, code: issueCode(a.db, { personId: owner }).code }, "Pixel", newSecretKey(random(48)), http)
  const ownerAs = { device: ownerPhone, token: (await openSession(ownerPhone, http, nonce())).token }
  // Renaming the team changes it for everyone: a phone signs it (capabilities.ts).
  const rename = (name: unknown, as: typeof ownerAs | null = ownerAs, sign = true) => {
    const body = JSON.stringify({ name })
    const signature = as && sign ? signedHeaders(as.device, "PATCH", "/api/team", body, nonce()) : {}
    return http(`${URL_}/api/team`, { method: "PATCH", headers: { "content-type": "application/json", ...(as && { authorization: `Bearer ${as.token}` }), ...signature }, body })
  }

  expect((await serverInfo(URL_, http)).name).toBeUndefined() // nobody named it yet
  // The app knows from the same table which requests wait for biometrics and a signature.
  expect([needsSignature(ownerPhone, "PATCH", "/api/team", { name: "x" }), needsSignature(ownerPhone, "PATCH", "/api/memories/m1", { state: "forgotten" })]).toEqual([true, false])
  const unsigned = await rename("Loja Aurora", ownerAs, false)
  expect([unsigned.status, await unsigned.json()]).toEqual([403, { error: "signature_required", capability: "global" }])
  expect((await rename("  Loja   Aurora ")).status).toBe(200)
  expect(await serverInfo(URL_, http)).toEqual({ mode: "server", needsOwner: false, name: "Loja Aurora", fingerprint })
  // Control characters, and invisible format ones (U+202E turns the text around, U+200B hides in it), are refused.
  for (const bad of ["", "x".repeat(61), "Loja\u0007Aurora", "Loja‮Aurora", "Loja​Aurora", 42]) expect([bad, (await rename(bad)).status]).toEqual([bad, 400])

  const bia = await claim({ url: URL_, code: issueCode(a.db, { role: "member" }).code }, "iPhone", newSecretKey(random(48)), http, "Bia")
  const biaAs = { device: bia, token: (await openSession(bia, http, nonce())).token }
  const asMember = await rename("Outro nome", biaAs) // signed, but a member
  expect([asMember.status, await asMember.json()]).toEqual([403, { error: "admins_only" }])
  expect((await rename("Outro nome", null)).status).toBe(403) // no session: the guard
  expect((await serverInfo(URL_, http)).name).toBe("Loja Aurora")
})

test("an invite comes with the QR and the link the phone reads, naming this server's key", async () => {
  const owner = (a.db.query("SELECT userId FROM auth_members WHERE role LIKE '%owner%' LIMIT 1").get() as { userId: string }).userId
  const phone = await claim({ url: URL_, code: issueCode(a.db, { personId: owner }).code }, "Pixel 8", newSecretKey(random(48)), http)
  const token = (await openSession(phone, http, nonce())).token
  const body = JSON.stringify({ role: "member", email: "new@x.test" })
  const made = await http(`${URL_}/api/team/invitations`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...signedHeaders(phone, "POST", "/api/team/invitations", body, nonce()) },
    body
  })
  expect(made.status).toBe(200)
  const invite = (await made.json()) as { code: string; qr: string; link: string }
  expect(parsePairing(invite.qr)).toEqual({ url: URL_, code: invite.code, fp: fingerprint })
  const link = new URL(invite.link)
  expect([link.protocol, link.host, link.searchParams.get("url"), link.searchParams.get("code"), link.searchParams.get("fp")]).toEqual(["zorel:", "pair", URL_, invite.code, fingerprint])
})
