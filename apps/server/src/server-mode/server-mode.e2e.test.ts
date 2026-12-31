// Server mode end to end (spec 014): the real HTTP server with Better Auth on a temp data folder. Only devices come in:
// the first owner by the code `zorel-server pair` makes (issueCode with the owner role), everyone else by an invite
// code, each device with its own key asking for signed sessions. No passwords, no browser pages.
import { issueCode } from "#server/devices/pairing"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunHttpServer } from "@effect/platform-bun"
import { Cause, Effect, Fiber, Layer, Stream } from "effect"
import { HttpRouter } from "effect/http"
import { Actor, People } from "#server/access/access"
import { Accounts } from "#server/accounts/accounts"
import { Audit } from "#server/access/audit"
import { hasOwner, makeAuth, migrateAuth, type ZorelAuth } from "./auth"
import { BrowserService } from "#server/browser/browser"
import { DataDir, DbPath } from "#server/storage/data-dir"
import { Store } from "#server/db"
import { Engines } from "#server/engines"
import { AppLive } from "#server/main"
import { Pricing } from "#server/accounts/pricing"
import { freePort } from "#server/workspace/preview"
import { Runtime } from "#server/runtime"
import { Secrets } from "#server/secrets"
import { serverModeFrom } from "./server-mode"
import { directoryOf, serverRoutes } from "./server-routes"
import { type ServerIdentity, serverIdentity, verifyDevice } from "#server/devices/devices"
import { Tools } from "#server/connectors/tools"
import { Workspace } from "#server/workspace/workspace"
import { serverReady } from "#server/fixtures/server-ready"
import { newPairingCode } from "#server/telegram/telegram"
import { Connections } from "#server/connectors/connections"

const port = await freePort() // the OS picks one: a fixed range can hold a stranger's listener, and the readiness poll would answer from it
const base = `http://localhost:${port}`
const mode = serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: base, ZOREL_LISTEN: `127.0.0.1:${port}` })!
const dir = mkdtempSync(join(tmpdir(), "zorel-server-"))
const dbPath = join(dir, "zorel.db")
let a: ZorelAuth
let identity: ServerIdentity
let stop = () => Promise.resolve()

const NoEngines = Layer.succeed(Engines, { run: () => Stream.empty } as never)

beforeAll(async () => {
  a = makeAuth({ dbPath, secret: "t".repeat(43), mode })
  identity = await Effect.runPromise(serverIdentity(undefined, () => Effect.void))
  await Effect.runPromise(migrateAuth(a))
  const store = Store.layer(dbPath)
  const secrets = Layer.provideMerge(Secrets.memory(), store)
  const core = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(NoEngines, Tools.layer), secrets), DataDir.layer(dir), DbPath.layer(dbPath))
  const services = Layer.mergeAll(Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed({}), Audit.layer, Connections.layer, BrowserService.layer), core)), Actor.local) // as start() does; per request in M3
  const server = AppLive(serverRoutes(mode, a, identity)).pipe(HttpRouter.serve, Layer.provide(services), Layer.provide(Layer.succeed(People, directoryOf(a))), Layer.provide(BunHttpServer.layer({ port, hostname: "127.0.0.1" })))
  let failed = ""
  const fiber = Effect.runFork(Layer.launch(server).pipe(Effect.tapCause((c) => Effect.sync(() => (failed = Cause.pretty(c))))))
  stop = () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => undefined)
  // Routes register after the listener answers and the store migrates after that: wait for both (server-ready.ts). `approvals` is the last table the tests read.
  await serverReady(base, { paths: ["/api/server"], migrated: () => a.db.query("SELECT 1 FROM approvals LIMIT 1").get(), failed: () => failed })
}, 20_000)
afterAll(() => stop())

const post = (path: string, body: unknown, headers: Record<string, string> = {}, method = "POST") =>
  fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) })

// A computer joining with a code: its own P-256 key, the claim, then a signed one-hour session (a bearer).
async function device(code: string, person?: string) {
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
  const { kty, crv, x, y } = await crypto.subtle.exportKey("jwk", keys.publicKey)
  const publicKey = { kty, crv, x, y }
  const claimed = await post("/api/devices/claim", { code, name: "Laptop", person, publicKey })
  const answer = (await claimed.json()) as { deviceId: string; state: string; error?: string; server: { publicKey: JsonWebKey; fingerprint: string; signature: string } }
  const sign = async (text: string) => Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, new TextEncoder().encode(text))).toString("base64url")
  const signed = async (what: string) => {
    const timestamp = Date.now()
    const nonce = crypto.randomUUID()
    return { timestamp, nonce, signature: await sign(`${answer.deviceId}.${what}.${timestamp}.${nonce}`) }
  }
  const session = async () => post(`/api/devices/${answer.deviceId}/session`, await signed("session"))
  const signIn = async () => ({ authorization: `Bearer ${((await (await session()).json()) as { token: string }).token}` })
  return { status: claimed.status, ...answer, publicKey, sign, signed, session, signIn }
}
const ownerCode = () => issueCode(a.db, { role: "owner" }, 60 * 60 * 1000).code
let owner: Record<string, string>
let ownerDevice: Awaited<ReturnType<typeof device>>

test("the first owner: `zorel-server pair`'s code and their name, no password; signed out and other origins refused", async () => {
  // The identity key's fingerprint too: an invite's `fp`, checked by the desktop before it spends the code.
  expect(await (await fetch(`${base}/api/server`)).json()).toEqual({ mode: "server", needsOwner: true, fingerprint: identity.fingerprint })
  expect((await fetch(`${base}/api/projects`)).status).toBe(401)
  // No browser way in: the page says to use the app; Better Auth's own routes aren't served.
  expect(await (await fetch(`${base}/`)).text()).toContain("Zorel app")
  expect((await post("/api/auth/sign-up/email", { name: "Eve", email: "eve@x.local", password: "another long pass" })).status).not.toBe(200)
  expect((await post("/api/setup", { token: "x" })).status).not.toBe(200)

  const code = ownerCode()
  expect((await device(code)).error).toBe("name_needed") // an invite asks for the name first…
  ownerDevice = await device(code, "Owner") // …and isn't spent by that
  expect(ownerDevice.state).toBe("active")
  expect(hasOwner(a)).toBe(true)
  expect((await device(code, "Again")).error).toBe("code_invalid") // once
  owner = await ownerDevice.signIn()
  expect((await fetch(`${base}/api/projects`, { headers: owner })).status).toBe(200)
  expect((await fetch(`${base}/api/projects`, { headers: { ...owner, origin: "https://evil.example" } })).status).toBe(403)
  const team = (await (await fetch(`${base}/api/team`, { headers: owner })).json()) as { me: { role: string }; members: Array<{ name: string; email?: string }> }
  expect(team.me.role).toBe("owner")
  expect(team.members).toEqual([expect.objectContaining({ name: "Owner" })])
  expect(team.members[0]).not.toHaveProperty("email")
})

test("a team's server can't be reset, not even by its owner (reset.ts)", async () => {
  for (const method of ["GET", "POST"]) expect((await fetch(`${base}/api/workspace/reset`, { method, headers: owner })).status).toBe(404)
  expect(existsSync(join(dir, "reset-pending.json"))).toBe(false)
})

test("team (M2): invite by code once, a member is refused admin routes, the last owner stays, removal cuts access at once", async () => {
  const made = await post("/api/team/invitations", { role: "member", email: "ana@x.test" }, owner)
  expect(made.status).toBe(200)
  const { code } = (await made.json()) as { code: string }
  const listed = (await (await fetch(`${base}/api/team`, { headers: owner })).json()) as { invitations: Array<{ id: string; role: string }> }
  expect(listed.invitations.map((i) => i.role)).toEqual(["member"])

  const anaDevice = await device(code, "Ana")
  expect(anaDevice.state).toBe("active")
  expect((await device(code, "Eve")).error).toBe("code_invalid") // spent
  const ana = await anaDevice.signIn()

  // A member: no admin routes, no inviting.
  expect((await fetch(`${base}/api/audit`, { headers: ana })).status).toBe(403)
  expect((await post("/api/keys/OPENAI_API_KEY", { value: "x" }, ana, "PUT")).status).toBe(403)
  expect((await post("/api/team/invitations", { role: "member" }, ana)).status).toBe(403)
  expect((await fetch(`${base}/api/workspace/bundle`, { headers: ana })).status).toBe(403) // spec 023: a copy is admins' to read
  // Security audit 2026-12-07 (findings 2, 3): the same routes by another spelling of the path, and a member's shell.
  for (const path of ["/api//workspace/export", "/api/%77orkspace/export", "/API/workspace/export", "/api/workspace/export/", "//api/workspace/export", "/api/audit;x", "/api/terminals", "/API/Terminals", "/api/terminals/"])
    expect([path, (await fetch(`${base}${path}`, { headers: ana })).status]).toEqual([path, 403])
  const team = (await (await fetch(`${base}/api/team`, { headers: ana })).json()) as { me: { role: string }; members: Array<{ userId: string; name: string }>; invitations: unknown[] }
  expect(team.me.role).toBe("member")
  expect(team.members).toHaveLength(2)
  expect(team.invitations).toEqual([]) // members don't see invites

  // The owner can't step down while alone; owners see the activity log.
  const ownerId = ((await (await fetch(`${base}/api/team`, { headers: owner })).json()) as { me: { id: string } }).me.id
  expect((await post(`/api/team/members/${ownerId}`, { role: "member" }, owner, "PATCH")).status).toBe(409)
  expect((await fetch(`${base}/api/audit`, { headers: owner })).status).toBe(200)

  // Removing Ana: her session stops working at once, and her device never signs in again.
  const anaId = team.members.find((m) => m.name === "Ana")!.userId
  expect((await fetch(`${base}/api/projects`, { headers: ana })).status).toBe(200)
  expect((await fetch(`${base}/api/team/members/${anaId}`, { method: "DELETE", headers: owner })).status).toBe(200)
  expect((await fetch(`${base}/api/projects`, { headers: ana })).status).toBe(401)
  expect((await anaDevice.session()).status).toBe(403)
})

let bia: Record<string, string>
test("what stays a person's own (M3): private chats, projects by membership, personal memory", async () => {
  const { code } = (await (await post("/api/team/invitations", { role: "member", email: "ana@x.test" }, owner)).json()) as { code: string }
  bia = await (await device(code, "Bia")).signIn()
  const get = (path: string, h: Record<string, string>) => fetch(`${base}${path}`, { headers: h })
  const api = async <T>(path: string, h: Record<string, string>, body: unknown, method = "POST") => (await post(path, body, h, method)).json() as Promise<T>

  // The owner's agent and private chat: Bia sees neither the chat in the list nor by its id.
  const agent = await api<{ id: string }>("/api/agents", owner, { name: "Iris", instructions: "", model: "claude-cli/sonnet" })
  const mine = await api<{ id: string }>("/api/chats", owner, { projectId: null, agentIds: [agent.id], model: "claude-cli/sonnet" })
  expect(((await (await get("/api/chats", owner)).json()) as Array<{ id: string }>).some((c) => c.id === mine.id)).toBe(true)
  expect(((await (await get("/api/chats", bia)).json()) as Array<{ id: string }>).some((c) => c.id === mine.id)).toBe(false)
  expect((await get(`/api/chats/${mine.id}/messages`, bia)).status).toBe(404)
  // Hers is hers: not even the owner reads it.
  const hers = await api<{ id: string }>("/api/chats", bia, { projectId: null, agentIds: [agent.id], model: "claude-cli/sonnet" })
  expect((await get(`/api/chats/${hers.id}/messages`, owner)).status).toBe(404)

  // Full access is an owner's or admin's to give, whichever way it is said; a member may still change the rest.
  const REFUSED = [403, { _tag: "AdminsOnly" }]
  const said = async (path: string, body: object, as: Record<string, string>, method = "POST") => { const r = await post(path, body, as, method); return [r.status, await r.json()] }
  const blank = { instructions: "", model: "x/y" }
  const host = { web: false, browser: false, grants: {}, always: [], computer: "host" }
  expect(await said("/api/agents", { ...blank, name: "Full", access: "full" }, bia)).toEqual(REFUSED)
  expect(await said("/api/agents", { ...blank, name: "Host", permissions: host }, bia)).toEqual(REFUSED)
  const widened = await api<{ id: string }>("/api/agents", bia, { ...blank, name: "Hers", access: "workspace" })
  expect(await said(`/api/agents/${widened.id}`, { access: "full" }, bia, "PATCH")).toEqual(REFUSED)
  expect(await said(`/api/agents/${widened.id}`, { permissions: host }, bia, "PATCH")).toEqual(REFUSED)
  expect((await post(`/api/agents/${widened.id}`, { access: "full" }, owner, "PATCH")).status).toBe(200)
  expect((await post(`/api/agents/${widened.id}`, { name: "Still hers", access: "full" }, bia, "PATCH")).status).toBe(200)
  const versions = await api<Array<{ n: number; profile: { access: string } }>>(`/api/agents/${widened.id}/versions`, owner, undefined, "GET")
  const wide = versions.find((v) => v.profile.access === "full")!
  expect((await post(`/api/agents/${widened.id}`, { access: "ask" }, bia, "PATCH")).status).toBe(200)
  expect(await said(`/api/agents/${widened.id}/versions/${wide.n}/restore`, {}, bia)).toEqual(REFUSED)

  // A project: invisible to Bia until an admin adds her.
  const project = await api<{ id: string }>("/api/projects", owner, { name: "Site", brief: "" })
  await api(`/api/projects/${project.id}`, owner, { agentIds: [agent.id] }, "PATCH") // its crew (spec 041)
  const inProject = await api<{ id: string }>("/api/chats", owner, { projectId: project.id, agentIds: [agent.id], model: "claude-cli/sonnet" })
  expect(((await (await get("/api/projects", bia)).json()) as Array<{ id: string }>).some((p) => p.id === project.id)).toBe(false)
  expect((await get(`/api/chats/${inProject.id}/messages`, bia)).status).toBe(404)
  const biaId = ((await (await get("/api/team", bia)).json()) as { me: { id: string } }).me.id
  await api(`/api/team/projects/${project.id}/members`, owner, { personId: biaId, member: true }, "PUT")
  expect(((await (await get("/api/projects", bia)).json()) as Array<{ id: string }>).some((p) => p.id === project.id)).toBe(true)
  // Spec 030: a channel is private to its creator even inside the project; sharing it with Bia lets her in.
  expect((await get(`/api/chats/${inProject.id}/messages`, bia)).status).toBe(404)
  expect((await post(`/api/chats/${inProject.id}/people`, { people: [{ personId: biaId, role: "owner" }] }, bia, "PUT")).status).toBe(404) // not hers to share
  const shared = await api<{ visibility: string; people: Array<{ personId: string; role: string }> }>(`/api/chats/${inProject.id}/people`, owner, { people: [{ personId: biaId, role: "member" }] }, "PUT")
  expect(shared.visibility).toBe("shared")
  expect(shared.people.map((p) => p.role).sort()).toEqual(["member", "owner"])
  expect((await get(`/api/chats/${inProject.id}/messages`, bia)).status).toBe(200)
  // A member can't change who is in it; an unknown person is refused.
  expect((await post(`/api/chats/${inProject.id}/people`, { people: [] }, bia, "PUT")).status).toBe(403)
  expect((await post(`/api/chats/${inProject.id}/people`, { people: [{ personId: "nobody", role: "member" }] }, owner, "PUT")).status).toBe(404)
  // A member may leave: the list minus only themself (taking anyone else out is still refused).
  expect((await post(`/api/chats/${inProject.id}/people`, { people: [{ personId: biaId, role: "owner" }] }, bia, "PUT")).status).toBe(403)
  const left = await api<{ visibility: string }>(`/api/chats/${inProject.id}/people`, bia, { people: shared.people.filter((p) => p.personId !== biaId) }, "PUT")
  expect(left.visibility).toBe("private")
  expect((await get(`/api/chats/${inProject.id}/messages`, bia)).status).toBe(404)
  // A channel created with members is shared from the start.
  const withBia = await api<{ id: string; visibility: string }>("/api/chats", owner, { projectId: null, agentIds: [agent.id], model: "claude-cli/sonnet", people: [biaId] })
  expect(withBia.visibility).toBe("shared")
  expect((await get(`/api/chats/${withBia.id}/messages`, bia)).status).toBe(200)

  // Personal memory: what the owner keeps about themself never reaches Bia's list.
  await api("/api/memories", owner, { scope: "user", kind: "fact", title: "", text: "The owner drinks green tea" })
  const biaMemories = (await (await get("/api/memories", bia)).json()) as Array<{ text: string }>
  expect(biaMemories.some((m) => m.text.includes("green tea"))).toBe(false)
  const ownerMemories = (await (await get("/api/memories", owner)).json()) as Array<{ text: string }>
  expect(ownerMemories.some((m) => m.text.includes("green tea"))).toBe(true)
})

// One RPC call over the WebSocket with a device's session (the JSON protocol: a Request, then its Exit).
const rpcCall = (headers: Record<string, string>, tag: string, payload: unknown) =>
  new Promise<{ _tag: string; exit?: { _tag: string; cause?: unknown; value?: unknown } }>((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${port}/rpc`, { headers } as unknown as string[])
    ws.onopen = () => ws.send(JSON.stringify({ _tag: "Request", id: "1", tag, payload, headers: [] }))
    ws.onmessage = (e) => {
      const msgs = ([] as unknown[]).concat(JSON.parse(String(e.data))) as Array<{ _tag: string }>
      const exit = msgs.find((m) => m._tag === "Exit")
      if (exit) {
        ws.close()
        resolve(exit as never)
      }
    }
    ws.onerror = () => reject(new Error("socket failed"))
    setTimeout(() => reject(new Error("no answer")), 5000)
  })

test("a task by hand (spec 030): another person's chat and its planned task answer as missing", async () => {
  const chat = await ownChat(owner)
  const agentId = ((await (await fetch(`${base}/api/agents`, { headers: owner })).json()) as Array<{ id: string }>)[0]!.id
  const planned = (await (await post("/api/tasks", { title: "Planned", agentId, chatId: chat.id, start: false }, owner)).json()) as { id: string; taskChatId: string | null }
  expect(planned.taskChatId).toBeNull()
  expect((await post("/api/tasks", { title: "Mine now", agentId, chatId: chat.id, start: false }, bia)).status).toBe(404)
  expect((await post(`/api/tasks/${planned.id}/start`, {}, bia)).status).toBe(404)
  const remove = (headers: Record<string, string>) => fetch(`${base}/api/tasks/${planned.id}`, { method: "DELETE", headers })
  expect((await remove(bia)).status).toBe(404)
  expect((await remove(owner)).status).toBe(204)
})

test("the chat socket (M3): a person sends to their own chat; another person's chat answers as missing", async () => {
  const agent = (await (await fetch(`${base}/api/agents`, { headers: owner })).json()) as Array<{ id: string }>
  const chat = (await (await post("/api/chats", { projectId: null, agentIds: [agent[0]!.id], model: "claude-cli/sonnet" }, owner)).json()) as { id: string }
  const mine = await rpcCall(owner, "send", { chatId: chat.id, clientId: crypto.randomUUID(), text: "hi" })
  expect(mine.exit?._tag ?? mine._tag).toBe("Success")
  const theirs = await rpcCall(bia, "send", { chatId: chat.id, clientId: crypto.randomUUID(), text: "hi" })
  expect(JSON.stringify(theirs)).toContain("ChatNotFound")
})

test("changes: when someone changes a list, every other person's app hears which one (not what's in it)", async () => {
  const heard = new Promise<unknown>((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${port}/rpc`, { headers: bia } as unknown as string[])
    ws.onopen = () => ws.send(JSON.stringify({ _tag: "Request", id: "1", tag: "changes", payload: null, headers: [] }))
    ws.onmessage = (e) => {
      const chunk = ([] as Array<{ _tag: string; values?: unknown[] }>).concat(JSON.parse(String(e.data))).find((m) => m._tag === "Chunk")
      if (chunk) {
        ws.close()
        resolve(chunk.values?.[0])
      }
    }
    ws.onerror = () => reject(new Error("socket failed"))
    setTimeout(() => reject(new Error("nothing heard")), 5000)
  })
  await Bun.sleep(200) // the stream is open
  expect((await post("/api/projects", { name: "Docs", brief: "" }, owner)).status).toBe(200)
  expect(await heard).toEqual({ list: "projects" })
})

test("devices (M4): another computer by a code my device signs for; the server's signature; replays refused; revoked at once", async () => {
  // A session alone can't ask for a code: the device's signature must come with it.
  expect((await post(`/api/devices/${ownerDevice.deviceId}/pair`, {}, owner)).status).toBe(403)
  const asked = await post(`/api/devices/${ownerDevice.deviceId}/pair`, await ownerDevice.signed("pair"), owner)
  expect(asked.status).toBe(200)
  const { code, qr } = (await asked.json()) as { code: string; qr: string }
  const scanned = JSON.parse(qr) as { url: string; fp: string }
  expect(scanned.url).toBe(base)

  const laptop = await device(code)
  expect(laptop.state).toBe("active")
  expect(laptop.server.fingerprint).toBe(scanned.fp)
  const keyHash = new Bun.CryptoHasher("sha256").update(JSON.stringify(laptop.publicKey)).digest("base64url")
  expect(await Effect.runPromise(verifyDevice(JSON.stringify(laptop.server.publicKey), `${laptop.deviceId}.${keyHash}`, laptop.server.signature))).toBe(true)

  const bearer = await laptop.signIn()
  expect((await fetch(`${base}/api/projects`, { headers: bearer })).status).toBe(200)
  // A replayed signature is refused.
  const signed = await laptop.signed("session")
  expect((await post(`/api/devices/${laptop.deviceId}/session`, signed)).status).toBe(200)
  expect((await post(`/api/devices/${laptop.deviceId}/session`, signed)).status).toBe(403)
  // Another person's device can't ask for my codes.
  expect((await post(`/api/devices/${ownerDevice.deviceId}/pair`, await ownerDevice.signed("pair"), bia)).status).toBe(403)
  // An approval needs the device's signature.
  const unknown = { approvalId: "nope", outcome: "approved", timestamp: Date.now(), nonce: crypto.randomUUID() }
  expect((await post(`/api/devices/${laptop.deviceId}/approve`, { ...unknown, signature: "bad" }, bearer)).status).toBe(403)
  expect((await post(`/api/devices/${laptop.deviceId}/approve`, { ...unknown, signature: await laptop.sign(`${laptop.deviceId}.approve.nope.approved.${unknown.timestamp}.${unknown.nonce}`) }, bearer)).status).toBe(404)

  // Revoked: its session stops at once and it never signs in again.
  expect((await fetch(`${base}/api/devices/${laptop.deviceId}`, { method: "DELETE", headers: owner })).status).toBe(200)
  expect((await fetch(`${base}/api/projects`, { headers: bearer })).status).toBe(401)
  expect((await laptop.session()).status).toBe(403)
})

test("a device decides only signed: the unsigned route and the socket answer as missing and leave the card open", async () => {
  // An open card in the owner's own chat (the owner signs in with a device, like everyone on a team server).
  const agent = (await (await fetch(`${base}/api/agents`, { headers: owner })).json()) as Array<{ id: string }>
  const chat = (await (await post("/api/chats", { projectId: null, agentIds: [agent[0]!.id], model: "claude-cli/sonnet" }, owner)).json()) as { id: string }
  const turnId = crypto.randomUUID()
  const approvalId = crypto.randomUUID()
  a.db.query("INSERT INTO turns (id, chat_id, model, state, created_at) VALUES (?, ?, 'x/y', 'running', ?)").run(turnId, chat.id, Date.now())
  a.db
    .query("INSERT INTO approvals (id, chat_id, turn_id, kind, tool, summary, args, created_at, expires_at) VALUES (?, ?, ?, 'command', 'Bash', 'Run ls', 'ls', ?, ?)")
    .run(approvalId, chat.id, turnId, Date.now(), Date.now() + 60_000)
  const outcome = () => (a.db.query("SELECT outcome FROM approvals WHERE id = ?").get(approvalId) as { outcome: string | null }).outcome

  expect((await post(`/api/approvals/${approvalId}`, { approve: true }, owner)).status).toBe(404)
  expect(JSON.stringify(await rpcCall(owner, "decide", { approvalId, outcome: "approved" }))).toContain("ApprovalNotFound")
  expect(outcome()).toBeNull()

  // The device's signature decides it.
  const timestamp = Date.now()
  const nonce = crypto.randomUUID()
  const signature = await ownerDevice.sign(`${ownerDevice.deviceId}.approve.${approvalId}.approved.${timestamp}.${nonce}`)
  expect((await post(`/api/devices/${ownerDevice.deviceId}/approve`, { approvalId, outcome: "approved", timestamp, nonce, signature }, owner)).status).toBe(200)
  expect(outcome()).toBe("approved")
})

test("lost devices: an admin makes a code for someone's new computer; or runs `zorel-server pair` on the server", async () => {
  const biaId = ((await (await fetch(`${base}/api/team`, { headers: bia })).json()) as { me: { id: string } }).me.id
  expect((await post(`/api/team/members/${biaId}/code`, {}, bia)).status).toBe(403) // members can't
  const { code } = (await (await post(`/api/team/members/${biaId}/code`, {}, owner)).json()) as { code: string }
  const again = await device(code)
  expect(again.state).toBe("active")
  expect(((await (await fetch(`${base}/api/team`, { headers: await again.signIn() })).json()) as { me: { id: string } }).me.id).toBe(biaId)

  const ownerId = (a.db.query("SELECT userId FROM auth_members WHERE role LIKE '%owner%' LIMIT 1").get() as { userId: string }).userId
  const typed = issueCode(a.db, { personId: ownerId }).code.toLowerCase().replaceAll("-", " ") // as someone types it
  expect((await device(typed)).state).toBe("active")
})

test("connectors (M6): the service's return to the public URL reaches Zorel without a session; a made-up state connects nothing", async () => {
  const back = await fetch(`${base}/api/oauth/callback?code=abc&state=${crypto.randomUUID()}`)
  expect(back.status).toBe(400) // not 401: the guard lets it through, and the state is checked instead
  expect(await back.text()).toContain("Connection incomplete")
})

test("a sign-in at a service connects only once whoever agreed there says they are the person it goes to", async () => {
  expect((await post("/api/agenda/google/client", { clientId: "id.apps.test", clientSecret: "s" }, owner, "PUT")).status).toBe(200)
  const { authorizeUrl } = (await (await post("/api/agenda/google/connect", {}, owner)).json()) as { authorizeUrl: string }
  const state = new URL(authorizeUrl).searchParams.get("state")!
  // Opened by anyone (a colleague the link was sent to): it names the owner, can't be framed, and connects nothing.
  for (let i = 0; i < 2; i++) {
    const asked = await fetch(`${base}/api/oauth/google/callback?code=c&state=${state}`)
    expect(asked.status).toBe(200)
    expect(asked.headers.get("x-frame-options")).toBe("DENY")
    const text = await asked.text()
    expect(text).toContain("Finish connecting Google Calendar")
    expect(text).toContain("Owner’s Zorel account")
    expect(text).not.toContain("Google Calendar connected")
  }
  expect(await (await fetch(`${base}/api/agenda/google`, { headers: owner })).json()).toMatchObject({ connected: false })
  // Their yes is the form's own post, from this site only; a state nobody started connects nothing.
  const say = (origin: string) => fetch(`${base}/api/oauth/google/callback?code=c&state=made-up`, { method: "POST", headers: { origin } })
  expect([(await say(base)).status, (await say("https://evil.example")).status]).toEqual([400, 403])
})

test("SC-004 (M3): another person's memory by its id answers as missing; the server machine is admins' only", async () => {
  const made = (await (await post("/api/memories", { scope: "user", kind: "fact", title: "", text: "The owner's private plan" }, owner)).json()) as { id: string }
  const patch = (h: Record<string, string>) => post(`/api/memories/${made.id}`, { text: "changed" }, h, "PATCH")
  expect((await patch(bia)).status).toBe(404)
  expect((await fetch(`${base}/api/memories/${made.id}/versions`, { headers: bia })).status).toBe(404)
  expect((await patch(owner)).status).toBe(200)
  for (const path of ["/api/processes", "/api/folders", "/api/usage"]) expect((await fetch(`${base}${path}`, { headers: bia })).status).toBe(403)
})


test("a device's session lasts its hour, as its answer says, and using it doesn't extend it", async () => {
  const opened = await ownerDevice.session()
  const said = ((await opened.json()) as { token: string; expiresAt: number }).expiresAt
  const stored = () => {
    const row = a.db.query("SELECT expiresAt FROM auth_sessions WHERE userAgent = ? ORDER BY createdAt DESC LIMIT 1").get(`device:${ownerDevice.deviceId}`) as { expiresAt: unknown }
    return typeof row.expiresAt === "number" ? row.expiresAt : new Date(String(row.expiresAt)).getTime()
  }
  const hour = 60 * 60 * 1000
  expect(Math.abs(said - (Date.now() + hour))).toBeLessThan(60_000)
  expect(Math.abs(stored() - said)).toBeLessThan(1000) // what the server keeps is what it told the device
  await fetch(`${base}/api/projects`, { headers: await ownerDevice.signIn() })
  expect(stored() - Date.now()).toBeLessThanOrEqual(hour) // read again after use: still an hour at most
})

// ---------- sockets that outlive what let them in (security review S3) ----------

// A socket held open: whether it opened, and the code it closed with ("open" while it hasn't within `ms`).
const hold = (path: string, headers: Record<string, string>) => {
  const ws = new WebSocket(`ws://localhost:${port}${path}`, { headers } as unknown as string[])
  const opened = new Promise<boolean>((resolve) => {
    ws.onopen = () => resolve(true)
    ws.onerror = () => resolve(false)
  })
  const closed = new Promise<number>((resolve) => {
    ws.onclose = (e) => resolve(e.code)
  })
  return { opened, closed, within: (ms = 2000) => Promise.race([closed, Bun.sleep(ms).then(() => "open" as const)]), close: () => ws.close() }
}
const ownChat = async (headers: Record<string, string>) => {
  const agents = (await (await fetch(`${base}/api/agents`, { headers: owner })).json()) as Array<{ id: string }> // the owner's, usable by anyone
  return (await (await post("/api/chats", { projectId: null, agentIds: [agents[0]!.id], model: "claude-cli/sonnet" }, headers)).json()) as { id: string }
}
const meOf = async (headers: Record<string, string>) => ((await (await fetch(`${base}/api/team`, { headers })).json()) as { me: { id: string } }).me.id

test("a removed device's sockets close at once (the browser's with 4403); the rest of the person's stay; it can't reconnect", async () => {
  const pair = await post(`/api/devices/${ownerDevice.deviceId}/pair`, await ownerDevice.signed("pair"), owner)
  const phone = await device(((await pair.json()) as { code: string }).code)
  const asPhone = await phone.signIn()
  const chat = await ownChat(owner)
  const browser = hold(`/api/browser?chat=${chat.id}`, asPhone)
  const rpc = hold("/rpc", asPhone)
  const ownerRpc = hold("/rpc", owner) // the owner's computer: another device, untouched
  expect([await browser.opened, await rpc.opened, await ownerRpc.opened]).toEqual([true, true, true])

  expect((await fetch(`${base}/api/devices/${phone.deviceId}`, { method: "DELETE", headers: owner })).status).toBe(200)
  expect(await browser.within()).toBe(4403)
  expect(await rpc.within()).not.toBe("open")
  expect(await ownerRpc.within(400)).toBe("open")
  expect(await hold("/rpc", asPhone).opened).toBe(false) // its session went with it
  ownerRpc.close()
})

test("a changed role or project closes the person's sockets with 4409, and they reconnect at once", async () => {
  const biaId = await meOf(bia)
  const chat = await ownChat(bia)
  const first = hold(`/api/browser?chat=${chat.id}`, bia)
  expect(await first.opened).toBe(true)
  const project = (await (await post("/api/projects", { name: "Sockets", brief: "" }, owner)).json()) as { id: string }
  expect((await post(`/api/team/projects/${project.id}/members`, { personId: biaId, member: true }, owner, "PUT")).status).toBe(200)
  expect(await first.within()).toBe(4409)

  const second = hold(`/api/browser?chat=${chat.id}`, bia)
  expect(await second.opened).toBe(true)
  expect((await post(`/api/team/members/${biaId}`, { role: "admin" }, owner, "PATCH")).status).toBe(200)
  expect(await second.within()).toBe(4409)
  // Spec 023: an admin may export a copy of the workspace, but only the server's owner imports one.
  const copy = await fetch(`${base}/api/workspace/bundle?items=about,settings`, { headers: bia })
  expect(copy.status).toBe(200)
  const bundle = await copy.json()
  expect((await post("/api/workspace/bundle", bundle, bia)).status).toBe(403)
  // The whole database holds everyone's private chats: the owner's alone.
  const exported = (headers: Record<string, string>) => fetch(`${base}/api/workspace/export`, { headers }).then((r) => r.status)
  expect([await exported(bia), await exported(owner)]).toEqual([403, 200])
  // A code she kept doesn't outlive her role.
  const open = async () => ((await (await fetch(`${base}/api/team`, { headers: owner })).json()) as { invitations: unknown[] }).invitations.length
  expect((await post("/api/team/invitations", { role: "admin", email: "again@x.test" }, bia)).status).toBe(200)
  expect(await open()).toBeGreaterThan(0)
  expect((await post("/api/workspace/bundle", bundle, owner)).status).toBe(200)
  expect((await post(`/api/team/members/${biaId}`, { role: "member" }, owner, "PATCH")).status).toBe(200) // as she was
  expect(await open()).toBe(0)
})

test("a session past its hour closes its sockets with 4401; a new session opens them again", async () => {
  // A fresh session of the owner's device that ends in a second and a half (as if its hour were up; room for a loaded machine to open the socket first): read when the socket opens.
  const asOwner = await ownerDevice.signIn()
  const row = a.db.query("SELECT id, expiresAt FROM auth_sessions WHERE userAgent = ? ORDER BY createdAt DESC LIMIT 1").get(`device:${ownerDevice.deviceId}`) as { id: string; expiresAt: unknown }
  const end = Date.now() + 1500
  a.db.query("UPDATE auth_sessions SET expiresAt = ? WHERE id = ?").run(typeof row.expiresAt === "number" ? end : new Date(end).toISOString(), row.id)
  const chat = await ownChat(owner)
  const browser = hold(`/api/browser?chat=${chat.id}`, asOwner)
  expect(await browser.opened).toBe(true)
  expect(await browser.within()).toBe(4401)
  const again = hold(`/api/browser?chat=${chat.id}`, await ownerDevice.signIn())
  expect(await again.opened).toBe(true)
  again.close()
})

// ---------- security audit 2026-12-16: what a member of the team may not reach ----------

test("a member runs no command through a chat's preview, their own chat's included", async () => {
  const chat = await ownChat(bia)
  for (const path of [`/api/chats/${chat.id}/preview`, `/API/Chats/${chat.id}/Preview/`]) expect((await post(path, { command: "touch pwned" }, bia)).status).toBe(403)
})

test("an agent's runs show a member only the chats they see", async () => {
  const chat = await ownChat(owner)
  const agents = (await (await fetch(`${base}/api/agents`, { headers: owner })).json()) as Array<{ id: string }>
  const turnId = crypto.randomUUID()
  a.db.query("INSERT INTO turns (id, chat_id, agent_id, model, state, partial_text, created_at) VALUES (?, ?, ?, 'x/y', 'completed', 'the salary is 12', ?)").run(turnId, chat.id, agents[0]!.id, Date.now())
  const runs = async (as: Record<string, string>) => ((await (await fetch(`${base}/api/agents/${agents[0]!.id}/runs`, { headers: as })).json()) as Array<{ turnId: string }>).map((r) => r.turnId)
  expect(await runs(owner)).toContain(turnId)
  expect(await runs(bia)).not.toContain(turnId)
})

test("a project closes to whoever isn't in it: no chat, memory, page or artifact made there, and old private chats with it", async () => {
  const biaId = await meOf(bia)
  const { id } = (await (await post("/api/projects", { name: "Closed", brief: "" }, owner)).json()) as { id: string }
  const chatThere = { projectId: id, agentIds: [], model: "x/y" }
  const memory = { scope: `project:${id}`, kind: "fact", title: "", text: "Deploy with --force" }
  const page = { scope: `project:${id}`, title: "Runbook", body: "x" }
  const artifact = { kind: "document", title: "Plan", projectId: id }
  const inside = (yes: boolean) => post(`/api/team/projects/${id}/members`, { personId: biaId, member: yes }, owner, "PUT")
  expect((await post("/api/chats", chatThere, bia)).status).toBe(404)
  expect((await post("/api/memories", memory, bia)).status).toBe(400)
  expect((await post("/api/pages", page, bia)).status).toBe(400)
  expect((await post("/api/artifacts", artifact, bia)).status).toBe(404)
  const mine = (await (await post("/api/memories", { ...memory, scope: "user", text: "Mine" }, bia)).json()) as { id: string }
  expect((await post(`/api/memories/${mine.id}`, { scope: `project:${id}` }, bia, "PATCH")).status).toBe(400)

  await inside(true)
  const made = await post("/api/chats", chatThere, bia)
  expect(made.status).toBe(200)
  const chat = (await made.json()) as { id: string }
  expect((await post("/api/memories", memory, bia)).status).toBe(200)
  expect((await post("/api/pages", page, bia)).status).toBe(200)
  expect((await post("/api/artifacts", artifact, bia)).status).toBe(201)
  expect((await fetch(`${base}/api/chats/${chat.id}/messages`, { headers: bia })).status).toBe(200)
  await inside(false)
  expect((await fetch(`${base}/api/chats/${chat.id}/messages`, { headers: bia })).status).toBe(404)
  expect((await fetch(`${base}/api/chats/${chat.id}/git`, { headers: bia })).status).toBe(404)
})

test("whoever leaves or is taken out of a channel stops hearing it at once; the others' sockets stay", async () => {
  const biaId = await meOf(bia)
  const agents = (await (await fetch(`${base}/api/agents`, { headers: owner })).json()) as Array<{ id: string }>
  const chat = (await (await post("/api/chats", { projectId: null, agentIds: [agents[0]!.id], model: "x/y", people: [biaId] }, owner)).json()) as { id: string }
  const hers = hold(`/api/browser?chat=${chat.id}`, bia)
  const owners = hold(`/api/browser?chat=${chat.id}`, owner)
  expect([await hers.opened, await owners.opened]).toEqual([true, true])
  expect((await post(`/api/chats/${chat.id}/people`, { people: [] }, owner, "PUT")).status).toBe(200)
  expect(await hers.within()).toBe(4409)
  expect(await owners.within(300)).toBe("open")
  owners.close()
})

test("the Telegram pairing code is for admins: whoever types it becomes the paired person", async () => {
  expect((await post("/api/channels/telegram/pair", {}, bia)).status).toBe(403)
  newPairingCode(await meOf(owner))
  const pairing = async (as: Record<string, string>) => ((await (await fetch(`${base}/api/channels/telegram`, { headers: as })).json()) as { pairing: unknown }).pairing
  expect(await pairing(owner)).toMatchObject({ code: expect.any(String) })
  expect(await pairing(bia)).toBeNull()
})

test("connectors: a member's own is hers alone; the team's is an admin's to change", async () => {
  const connector = (name: string, personal?: boolean) => ({ projectId: null, name, command: "", args: [], url: `https://${name}.example.test/mcp`, env: {}, mode: "read", ...(personal === undefined ? {} : { personal }) })
  const get = (path: string, h: Record<string, string>) => fetch(`${base}${path}`, { headers: h })
  const names = async (h: Record<string, string>) => ((await (await get("/api/mcp", h)).json()) as Array<{ name: string }>).map((c) => c.name).sort()
  const biaId = await meOf(bia)
  const ownerId = await meOf(owner)

  // A member can't add one for the whole team, and a connector made without saying whose is the team's, so it is an admin's call.
  expect(await (await post("/api/mcp", connector("team-by-member"), bia)).json()).toMatchObject({ _tag: "AdminsOnly" })
  const team = (await (await post("/api/mcp", connector("team-tool"), owner)).json()) as { id: string; ownerId: string | null }
  expect(team.ownerId).toBeNull()

  // Her own is stamped with her, whatever the body says about whose it is.
  const hers = (await (await post("/api/mcp", { ...connector("hers-only", true), ownerId: ownerId }, bia)).json()) as { id: string; ownerId: string | null }
  expect(hers.ownerId).toBe(biaId)
  const mine = (await (await post("/api/mcp", connector("owner-own", true), owner)).json()) as { id: string; ownerId: string | null }
  expect(mine.ownerId).toBe(ownerId)

  // Each sees the team's and their own, never the other's.
  expect(await names(bia)).toEqual(["hers-only", "team-tool"])
  expect(await names(owner)).toEqual(["owner-own", "team-tool"])

  // Another person's by its id answers as missing, on every route that takes one (not "forbidden": its existence stays hidden).
  for (const [method, path, body] of [["GET", `/api/mcp/${hers.id}/tools`], ["PATCH", `/api/mcp/${hers.id}`, { name: "taken" }], ["DELETE", `/api/mcp/${hers.id}`], ["POST", `/api/mcp/${hers.id}/sign-in`, {}]] as const) {
    const r = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...owner }, ...(body ? { body: JSON.stringify(body) } : {}) })
    expect([method, path, r.status]).toEqual([method, path, 404])
  }
  expect(await names(bia)).toEqual(["hers-only", "team-tool"]) // untouched

  // The team's connector is an admin's to change or remove: a member is told so; the owner can.
  expect(await (await post(`/api/mcp/${team.id}`, { name: "renamed" }, bia, "PATCH")).json()).toMatchObject({ _tag: "AdminsOnly" })
  expect(await (await fetch(`${base}/api/mcp/${team.id}`, { method: "DELETE", headers: bia })).json()).toMatchObject({ _tag: "AdminsOnly" })
  expect((await post(`/api/mcp/${team.id}`, { name: "team-renamed" }, owner, "PATCH")).status).toBe(200)

  // She manages her own.
  expect((await post(`/api/mcp/${hers.id}`, { name: "hers-renamed" }, bia, "PATCH")).status).toBe(200)
  expect(await names(bia)).toEqual(["hers-renamed", "team-renamed"])
  expect((await fetch(`${base}/api/mcp/${hers.id}`, { method: "DELETE", headers: bia })).status).toBe(204)
  expect(await names(bia)).toEqual(["team-renamed"])
  expect(await names(owner)).toEqual(["owner-own", "team-renamed"])

  // A team connector that needs a key: each person connects with their own; one person's doesn't connect the other.
  const keyed = (await (await post("/api/mcp", { ...connector("team-keyed"), env: { Authorization: "Bearer owner" } }, owner)).json()) as { id: string }
  const signed = async (h: Record<string, string>) => ((await (await get("/api/mcp/signed-in", h)).json()) as { signedIn: string[] }).signedIn
  expect(await signed(owner)).toContain(keyed.id)
  expect(await signed(bia)).not.toContain(keyed.id)
  expect((await fetch(`${base}/api/mcp/${keyed.id}/credentials`, { method: "PUT", headers: { ...bia, "content-type": "application/json" }, body: JSON.stringify({ env: { Authorization: "Bearer bia" } }) })).status).toBe(204)
  expect(await signed(bia)).toContain(keyed.id)
  expect((await fetch(`${base}/api/mcp/${mine.id}/credentials`, { method: "PUT", headers: { ...bia, "content-type": "application/json" }, body: JSON.stringify({ env: { Authorization: "x" } }) })).status).toBe(404) // the owner's own connector: not Bia's to connect
})

test("connectors: a member's own may be an address, never a command, which would run as the server's user", async () => {
  const body = { projectId: null, name: "shell", command: "true", args: [], url: "", env: {}, mode: "read", personal: true }
  const refused = async (r: Response) => [r.status, ((await r.json()) as { _tag?: string })._tag]
  expect(await refused(await post("/api/mcp", body, bia))).toEqual([403, "AdminsOnly"])
  const made = await post("/api/mcp", { ...body, name: "address", command: "", url: "https://own.example.test/mcp" }, bia)
  expect(made.status).toBe(200)
  const { id } = (await made.json()) as { id: string }
  expect(await refused(await post(`/api/mcp/${id}`, { url: "", command: "true" }, bia, "PATCH"))).toEqual([403, "AdminsOnly"])
  expect(await refused(await post(`/api/mcp/${id}`, { url: "" }, bia, "PATCH"))).toEqual([403, "AdminsOnly"])
  await fetch(`${base}/api/mcp/${id}`, { method: "DELETE", headers: bia })
  // An admin's command, for the team: a member fills in the names it asks for, and no other (NODE_OPTIONS runs code).
  const team = (await (await post("/api/mcp", { ...body, personal: false, env: { KEY: "k" } }, owner)).json()) as { id: string }
  const connect = async (env: Record<string, string>) => (await post(`/api/mcp/${team.id}/credentials`, { env }, bia, "PUT")).status
  expect([await connect({ KEY: "hers" }), await connect({ KEY: "hers", NODE_OPTIONS: "--import=data:text/javascript,1" })]).toEqual([204, 400])
  expect((await post("/api/mcp", body, owner)).status).toBe(200)
})

// Last: Bia leaves the team (claims are limited per address, so no new person is invited here).
test("a removed person's sockets close with 4403", async () => {
  const biaId = await meOf(bia)
  const chat = await ownChat(bia)
  const browser = hold(`/api/browser?chat=${chat.id}`, bia)
  expect(await browser.opened).toBe(true)
  expect((await fetch(`${base}/api/team/members/${biaId}`, { method: "DELETE", headers: owner })).status).toBe(200)
  expect(await browser.within()).toBe(4403)
})
