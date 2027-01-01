// WhatsApp over HTTP (spec 065) on a team server: only owners and admins, each with the numbers they linked.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { BunHttpServer } from "@effect/platform-bun"
import type { WhatsAppConversation, WhatsAppMessage, WhatsAppNumber } from "@zorel/contracts"
import { Cause, Effect, Fiber, Layer, Stream } from "effect"
import { HttpRouter } from "effect/http"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Actor } from "#server/access/access"
import { Accounts } from "#server/accounts/accounts"
import { Audit } from "#server/access/audit"
import { makeAuth, migrateAuth, type ZorelAuth } from "#server/server-mode/auth"
import { BrowserService } from "#server/browser/browser"
import { DataDir, DbPath } from "#server/storage/data-dir"
import { Connections } from "#server/connectors/connections"
import { Store } from "#server/db"
import { serverIdentity } from "#server/devices/devices"
import { Engines } from "#server/engines"
import { AppLive } from "#server/main"
import { issueCode } from "#server/devices/pairing"
import { freePort } from "#server/workspace/preview"
import { Pricing } from "#server/accounts/pricing"
import { Runtime } from "#server/runtime"
import { Secrets } from "#server/secrets"
import { serverModeFrom } from "#server/server-mode/server-mode"
import { serverReady } from "#server/fixtures/server-ready"
import { fakeWhatsapp } from "#server/fixtures/whatsapp-program"
import { serverRoutes } from "#server/server-mode/server-routes"
import { Tools } from "#server/connectors/tools"
import { Workspace } from "#server/workspace/workspace"

const port = await freePort()
const base = `http://localhost:${port}`
const mode = serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: base, ZOREL_LISTEN: `127.0.0.1:${port}` })!
const dir = mkdtempSync(join(tmpdir(), "zorel-whatsapp-e2e-"))
const dbPath = join(dir, "zorel.db")
const fake = fakeWhatsapp()
let a: ZorelAuth
let stop = () => Promise.resolve()

/** Someone joins from a computer; the answer calls the API as them, signing what must be signed. */
async function person(role: "owner" | "admin" | "member", name: string) {
  const { code } = issueCode(a.db, { role }, 3_600_000)
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
  const { kty, crv, x, y } = await crypto.subtle.exportKey("jwk", keys.publicKey)
  const send = (path: string, body: unknown) => fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json())
  const { deviceId } = (await send("/api/devices/claim", { code, name, person: name, publicKey: { kty, crv, x, y } })) as { deviceId: string }
  const [timestamp, nonce] = [Date.now(), crypto.randomUUID()]
  const signature = Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, new TextEncoder().encode(`${deviceId}.session.${timestamp}.${nonce}`))).toString("base64url")
  const { token } = (await send(`/api/devices/${deviceId}/session`, { timestamp, nonce, signature })) as { token: string }
  return async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${base}/api/whatsapp${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body !== undefined && { "content-type": "application/json" }) }, ...(body !== undefined && { body: JSON.stringify(body) }) })
    const text = await r.text()
    return { status: r.status, text, json: (text && r.headers.get("content-type")?.includes("json") ? JSON.parse(text) : undefined) as never }
  }
}
type Caller = Awaited<ReturnType<typeof person>>
let ana: Caller
let bia: Caller
let caio: Caller

beforeAll(async () => {
  a = makeAuth({ dbPath, secret: "t".repeat(43), mode })
  const identity = await Effect.runPromise(serverIdentity(undefined, () => Effect.void))
  await Effect.runPromise(migrateAuth(a))
  const secrets = Layer.provideMerge(Secrets.memory(), Store.layer(dbPath))
  const core = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(Layer.succeed(Engines, { run: () => Stream.empty } as never), Tools.layer), secrets), DataDir.layer(dir), DbPath.layer(dbPath), fake.layer)
  const services = Layer.mergeAll(Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed({}), Audit.layer, Connections.layer, BrowserService.layer), core)), Actor.local)
  const server = AppLive(serverRoutes(mode, a, identity)).pipe(HttpRouter.serve, Layer.provide(services), Layer.provide(BunHttpServer.layer({ port, hostname: "127.0.0.1" })))
  let failed = ""
  const fiber = Effect.runFork(Layer.launch(server).pipe(Effect.tapCause((c) => Effect.sync(() => (failed = Cause.pretty(c))))))
  stop = () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => undefined)
  await serverReady(base, { paths: ["/api/server"], migrated: () => a.db.query("SELECT 1 FROM whatsapp_numbers LIMIT 1").get(), failed: () => failed })
  ana = await person("owner", "Ana")
  bia = await person("admin", "Bia")
  caio = await person("member", "Caio")
}, 30_000)
afterAll(async () => {
  await stop()
  fake.stop()
  rmSync(dir, { recursive: true, force: true })
})
const until = async (ok: () => Promise<boolean> | boolean) => {
  for (let i = 0; i < 300; i++) if (await ok()) return
    else await Bun.sleep(10)
  throw new Error("timed out")
}
const numbers = async (who: Caller) => ((await who("GET", "")).json as { numbers: WhatsAppNumber[] }).numbers

test("an admin links a number, gives a conversation and unlinks it; nobody else sees any of it", async () => {
  expect((await caio("GET", "")).status).toBe(403)
  expect((await caio("POST", "/numbers", { name: "Mine" })).status).toBe(403)

  const made = (await ana("POST", "/numbers", { name: "Shop" })).json as WhatsAppNumber
  expect(made).toMatchObject({ name: "Shop", phone: null, state: "linking", dailyMessages: 50, dailyContacts: 5, pauseMinutes: 60 })
  await until(() => fake.of(made.id)?.asked.length === 1)
  const program = fake.of(made.id)!
  program.say("qr", { code: "2@code", expires: Date.now() + 20_000 })
  await until(async () => (await numbers(ana))[0]?.qr?.code === "2@code")
  fake.on.reply = ({ method }) => (method === "contacts" ? { result: [{ chat: "5522@s.whatsapp.net", name: "Zé" }, { chat: "5533@s.whatsapp.net", name: "Bruno" }] } : undefined)
  program.say("connected", { phone: "5511" })
  await until(async () => (await numbers(ana))[0]?.state === "connected")
  expect((await numbers(ana))[0]).toMatchObject({ phone: "5511", qr: null, problem: null })

  const at = `/numbers/${made.id}`
  expect((await ana("PATCH", at, { dailyMessages: 10 })).json).toMatchObject({ dailyMessages: 10, dailyContacts: 5 } as never)
  expect((await ana("PATCH", at, { dailyMessages: 100_000 })).status).toBe(400)
  expect(((await ana("GET", `${at}/contacts`)).json as Array<{ name: string }>).map((c) => c.name)).toEqual(["Bruno", "Zé"])
  expect((await ana("POST", `${at}/conversations`, { contact: "5599@s.whatsapp.net" })).status).toBe(404) // not in the address book
  const c = (await ana("POST", `${at}/conversations`, { contact: "5522@s.whatsapp.net" })).json as WhatsAppConversation
  expect(c).toMatchObject({ name: "Zé", phone: "5522", lastAt: null, agentId: null, alone: false })

  const agentId = crypto.randomUUID()
  a.db.query("INSERT INTO agents (id, name, model, instructions, created_at) VALUES (?, 'Ada', 'x/y', '', 1)").run(agentId)
  expect((await ana("PUT", `/conversations/${c.id}/agent`, { agentId: "nobody", alone: false })).status).toBe(404)
  const given = (await ana("PUT", `/conversations/${c.id}/agent`, { agentId, alone: true })).json as WhatsAppConversation
  expect(given).toMatchObject({ agentId, alone: true })
  expect(given.chatId).toBeString()
  expect((await ana("GET", "")).json).toMatchObject({ chats: [{ chatId: given.chatId, conversationId: c.id }] } as never)
  expect((await ana("POST", `/conversations/${c.id}/resume`)).status).toBe(200)

  // The person reads and answers it here.
  const talk = `/conversations/${c.id}`
  program.say("message", { chat: "5522@s.whatsapp.net", id: "M1", fromMe: false, at: Date.now(), kind: "text", text: "is it open?" })
  const zeNow = async () => ((await ana("GET", `${at}/conversations`)).json as WhatsAppConversation[])[0]!
  await until(async () => (await zeNow()).unread === 1)
  expect((await zeNow()).last).toMatchObject({ from: "contact", text: "is it open?" })
  expect((await ana("POST", `${talk}/seen`)).status).toBe(204)
  expect((await zeNow()).unread).toBe(0)
  expect((await ana("POST", `${talk}/messages`, { text: "  " })).status).toBe(400)
  expect((await ana("POST", `${talk}/messages`, { text: "It is" })).json).toMatchObject({ from: "zorel", state: "sent", text: "It is", approved: false } as never)
  expect(((await ana("GET", `${talk}/messages`)).json as WhatsAppMessage[]).map((m) => m.from)).toEqual(["contact", "zorel"])
  expect((await zeNow()).pausedUntil).toBeGreaterThan(Date.now())
  // A voice message: nothing to hear it with here, and a text or an unknown one isn't for hearing.
  program.say("message", { chat: "5522@s.whatsapp.net", id: "V 1/2", fromMe: false, at: Date.now(), kind: "voice", text: "", audio: { ref: "sealed", seconds: 1, wave: [3, 90] } })
  await until(async () => (await zeNow()).last?.kind === "voice")
  const hear = (id: string) => `${talk}/messages/${encodeURIComponent(id)}/hear`
  expect((await zeNow()).last).toMatchObject({ hearing: null, audio: { seconds: 1, wave: [3, 90] } })
  expect((await ana("GET", `${talk}/messages`)).text).not.toContain("sealed")
  const sound = `${talk}/messages/${encodeURIComponent("V 1/2")}/audio`
  const voice = Buffer.from(await Bun.file(join(import.meta.dir, "../fixtures/voice.ogg")).arrayBuffer())
  fake.on.reply = ({ method, params }) => (method === "audio" && params.ref === "sealed" ? { result: { data: voice.toString("base64") } } : undefined)
  const played = await ana("GET", sound)
  expect([played.status, played.text.slice(0, 4), played.text.slice(8, 12)]).toEqual([200, "RIFF", "WAVE"])
  fake.on.reply = ({ method }) => (method === "audio" ? { code: "failed" } : undefined)
  expect((await ana("GET", sound)).status).toBe(503)
  expect(await Promise.all(["V 1/2", "M1", "none"].map(async (id) => (await ana("POST", hear(id))).status))).toEqual([503, 404, 404])
  expect((await ana("POST", `${talk}/resume`)).json).toMatchObject({ pausedUntil: null } as never)
  expect(((await ana("POST", `${talk}/pause`)).json as WhatsAppConversation).pausedUntil).toBeGreaterThan(Date.now())
  for (const [method, path, body] of [["GET", `${talk}/messages`], ["POST", `${talk}/messages`, { text: "hi" }], ["POST", `${talk}/seen`], ["POST", `${talk}/pause`], ["POST", hear("V 1/2")], ["GET", sound]] as const)
    expect([path, (await bia(method, path, body)).status, (await caio(method, path, body)).status]).toEqual([path, 404, 403])

  // Another admin's: not there.
  expect(await numbers(bia)).toEqual([])
  for (const [method, path, body] of [["POST", `${at}/link`], ["PATCH", at, { name: "x" }], ["DELETE", at], ["GET", `${at}/conversations`], ["GET", `${at}/contacts`], ["POST", `${at}/conversations`, { contact: "5522@s.whatsapp.net" }], ["PUT", `/conversations/${c.id}/agent`, { agentId: null, alone: false }], ["POST", `/conversations/${c.id}/resume`]] as const)
    expect([method, path, (await bia(method, path, body)).status]).toEqual([method, path, 404])

  const session = join(dir, "whatsapp", `${made.id}.db`)
  writeFileSync(session, "keys")
  expect((await ana("DELETE", at)).json).toEqual({ told: true } as never)
  expect(program.asked.at(-1)?.method).toBe("logout")
  await until(() => !program.alive)
  expect(existsSync(session)).toBe(false)
  expect(await numbers(ana)).toEqual([])
  expect(a.db.query("SELECT count(*) AS n FROM whatsapp_conversations").get()).toEqual({ n: 0 })
  expect(a.db.query("SELECT permissions FROM agents WHERE id = ?").get(agentId)).not.toMatchObject({ permissions: expect.stringContaining("whatsapp:") })

  const audited = a.db.query("SELECT * FROM audit_events WHERE action LIKE 'whatsapp.%' ORDER BY at").all() as Array<{ action: string }>
  expect([...new Set(audited.map((e) => e.action))]).toEqual(["whatsapp.linked", "whatsapp.given", "whatsapp.unlinked"])
  for (const secret of ["5511", "5522", "Zé", "2@code"]) expect(JSON.stringify(audited)).not.toContain(secret)
}, 30_000)
