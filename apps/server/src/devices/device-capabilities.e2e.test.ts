// The capability matrix end to end (packages/contracts capabilities.ts): the real server in server mode, a computer and
// a phone of the same owner. Reading and working are free; a phone signs what decides, controls or changes for
// everyone, with the generic signature in three headers. A computer keeps working as before (the desktop app signs
// only its approvals and codes). Its own server, so its device claims don't count against another file's limit.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { BunHttpServer } from "@effect/platform-bun"
import { SIGNATURE_HEADERS, signedRequestText } from "@zorel/contracts/capabilities"
import { Cause, Effect, Fiber, Layer, Stream } from "effect"
import { HttpRouter } from "effect/http"
import { Actor } from "#server/access/access"
import { Accounts } from "#server/accounts/accounts"
import { Audit } from "#server/access/audit"
import { makeAuth, migrateAuth, type ZorelAuth } from "#server/server-mode/auth"
import { BrowserService } from "#server/browser/browser"
import { DataDir, DbPath } from "#server/storage/data-dir"
import { Store } from "#server/db"
import { serverIdentity } from "./devices"
import { Engines } from "#server/engines"
import { AppLive } from "#server/main"
import { issueCode } from "./pairing"
import { Pricing } from "#server/accounts/pricing"
import { freePort } from "#server/workspace/preview"
import { Runtime } from "#server/runtime"
import { Secrets } from "#server/secrets"
import { serverModeFrom } from "#server/server-mode/server-mode"
import { serverRoutes } from "#server/server-mode/server-routes"
import { Tools } from "#server/connectors/tools"
import { Workspace } from "#server/workspace/workspace"
import { serverReady } from "#server/fixtures/server-ready"
import { Connections } from "#server/connectors/connections"

const port = await freePort() // the OS picks one: a fixed range can hold a stranger's listener, and the readiness poll would answer from it
const base = `http://localhost:${port}`
const dir = realpathSync(mkdtempSync(join(tmpdir(), "zorel-capabilities-"))) // Zorel's data
const disk = realpathSync(mkdtempSync(join(tmpdir(), "zorel-capabilities-disk-"))) // the team computer's other folders
const projects = join(disk, "projetos") // the one folder projects are picked from (ZOREL_FOLDER_ROOTS)
for (const d of ["projetos/loja/.git", "projetos/.ssh", "fora"]) mkdirSync(join(disk, d), { recursive: true })
const mode = serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: base, ZOREL_LISTEN: `127.0.0.1:${port}`, ZOREL_FOLDER_ROOTS: projects })!
const dbPath = join(dir, "zorel.db")
let a: ZorelAuth
let stop = () => Promise.resolve()
const NoEngines = Layer.succeed(Engines, { run: () => Stream.empty } as never)

beforeAll(async () => {
  a = makeAuth({ dbPath, secret: "t".repeat(43), mode })
  const identity = await Effect.runPromise(serverIdentity(undefined, () => Effect.void))
  await Effect.runPromise(migrateAuth(a))
  const store = Store.layer(dbPath)
  const secrets = Layer.provideMerge(Secrets.memory(), store)
  const core = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(NoEngines, Tools.layer), secrets), DataDir.layer(dir), DbPath.layer(dbPath))
  const services = Layer.mergeAll(Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed({}), Audit.layer, Connections.layer, BrowserService.layer), core)), Actor.local)
  const server = AppLive(serverRoutes(mode, a, identity)).pipe(HttpRouter.serve, Layer.provide(services), Layer.provide(BunHttpServer.layer({ port, hostname: "127.0.0.1" })))
  let failed = ""
  const fiber = Effect.runFork(Layer.launch(server).pipe(Effect.tapCause((c) => Effect.sync(() => (failed = Cause.pretty(c))))))
  stop = () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => undefined)
  // Routes register after the listener answers and the store migrates after that: wait for both (server-ready.ts). `approvals` is the last table the tests read.
  await serverReady(base, { paths: ["/api/server"], migrated: () => a.db.query("SELECT 1 FROM approvals LIMIT 1").get(), failed: () => failed })
}, 20_000)
afterAll(() => stop())

const ECDSA = { name: "ECDSA", namedCurve: "P-256" } as const
const SIGN = { name: "ECDSA", hash: "SHA-256" } as const
const b64u = (bytes: ArrayBuffer) => Buffer.from(bytes).toString("base64url")
const sha = (text: string) => createHash("sha256").update(text).digest("base64url")
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) })

// A device: its key, its claim (as a phone or a computer), a signed session, and the generic signature for a request.
async function device(code: string, kind: "phone" | "computer", person?: string) {
  const keys = await crypto.subtle.generateKey(ECDSA, true, ["sign", "verify"])
  const { kty, crv, x, y } = await crypto.subtle.exportKey("jwk", keys.publicKey)
  const claimed = (await (await post("/api/devices/claim", { code, name: kind, kind, person, publicKey: { kty, crv, x, y } })).json()) as { deviceId: string }
  const id = claimed.deviceId
  const sign = async (text: string) => b64u(await crypto.subtle.sign(SIGN, keys.privateKey, new TextEncoder().encode(text)))
  const bearer = async () => {
    const timestamp = Date.now()
    const nonce = crypto.randomUUID()
    const answer = await post(`/api/devices/${id}/session`, { timestamp, nonce, signature: await sign(`${id}.session.${timestamp}.${nonce}`) })
    return { authorization: `Bearer ${((await answer.json()) as { token: string }).token}` }
  }
  // The three headers over the canonical text; `as` signs for another device's id (a key that isn't its own).
  const signed = async (method: string, path: string, body = "", as = id) => {
    const signedAt = Date.now()
    const nonce = crypto.randomUUID()
    const text = signedRequestText({ deviceId: as, method, path, bodySha256: sha(body), signedAt, nonce })
    return { [SIGNATURE_HEADERS.signature]: await sign(text), [SIGNATURE_HEADERS.signedAt]: String(signedAt), [SIGNATURE_HEADERS.nonce]: nonce }
  }
  return { id, sign, bearer, signed }
}
type Device = Awaited<ReturnType<typeof device>>

let computer: Device
let phone: Device
let asComputer: Record<string, string>
let asPhone: Record<string, string>
let agentId: string
let chatId: string

// A request as the phone: signed or not, with the body exactly as signed.
const send = async (method: string, path: string, body?: unknown, sign = false, headers: Record<string, string> = {}) => {
  const text = body === undefined ? "" : JSON.stringify(body)
  const signature = sign ? await phone.signed(method, path, text) : {}
  return fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...asPhone, ...signature, ...headers }, ...(body !== undefined && { body: text }) })
}
const openCard = () => {
  const turnId = crypto.randomUUID()
  const approvalId = crypto.randomUUID()
  a.db.query("INSERT INTO turns (id, chat_id, model, state, created_at) VALUES (?, ?, 'x/y', 'running', ?)").run(turnId, chatId, Date.now())
  a.db
    .query("INSERT INTO approvals (id, chat_id, turn_id, kind, tool, summary, args, created_at, expires_at) VALUES (?, ?, ?, 'command', 'Bash', 'Run ls', 'ls', ?, ?)")
    .run(approvalId, chatId, turnId, Date.now(), Date.now() + 60_000)
  return { approvalId, outcome: () => (a.db.query("SELECT outcome FROM approvals WHERE id = ?").get(approvalId) as { outcome: string | null }).outcome }
}
// A socket's first message, or false when it doesn't open.
const firstMessage = (path: string, headers: Record<string, string>) =>
  new Promise<unknown>((resolve) => {
    const ws = new WebSocket(`ws://localhost:${port}${path}`, { headers } as unknown as string[])
    ws.onmessage = (e) => {
      resolve(JSON.parse(String(e.data)))
      ws.close()
    }
    ws.onerror = () => resolve(false)
    setTimeout(() => resolve("timeout"), 4000)
  })
const opens = (path: string, headers: Record<string, string>) =>
  new Promise<boolean>((resolve) => {
    const ws = new WebSocket(`ws://localhost:${port}${path}`, { headers } as unknown as string[])
    ws.onopen = () => {
      resolve(true)
      ws.close()
    }
    ws.onerror = () => resolve(false)
  })

test("the owner's computer and phone come in; the phone reads and works without signing", async () => {
  computer = await device(issueCode(a.db, { role: "owner" }).code, "computer", "Ana")
  asComputer = await computer.bearer()
  const pair = await post(`/api/devices/${computer.id}/pair`, await (async () => {
    const timestamp = Date.now()
    const nonce = crypto.randomUUID()
    return { timestamp, nonce, signature: await computer.sign(`${computer.id}.pair.${timestamp}.${nonce}`) }
  })(), asComputer)
  phone = await device(((await pair.json()) as { code: string }).code, "phone")
  asPhone = await phone.bearer()
  agentId = ((await (await post("/api/agents", { name: "Iris", instructions: "", model: "claude-cli/sonnet" }, asComputer)).json()) as { id: string }).id

  expect((await send("GET", "/api/chats")).status).toBe(200) // read
  const created = await send("POST", "/api/chats", { projectId: null, agentIds: [agentId], model: "claude-cli/sonnet" }) // work
  expect(created.status).toBe(200)
  chatId = ((await created.json()) as { id: string }).id
  expect((await send("PATCH", `/api/chats/${chatId}`, { title: "Lançamento" })).status).toBe(200) // work
})

test("deciding is signed: an unsigned approval is refused and the card stays open; signed, it's decided", async () => {
  const card = openCard()
  const unsigned = await send("POST", `/api/approvals/${card.approvalId}`, { approve: true })
  expect([unsigned.status, await unsigned.json()]).toEqual([403, { error: "signature_required", capability: "decide" }])
  expect(card.outcome()).toBeNull()
  expect((await send("POST", `/api/approvals/${card.approvalId}`, { approve: true }, true)).status).toBe(204)
  expect(card.outcome()).toBe("approved")
})

test("changing for everyone is signed: an agent, a chat's access, the team", async () => {
  const unsigned = await send("PATCH", `/api/agents/${agentId}`, { name: "Iris Dois" })
  expect([unsigned.status, await unsigned.json()]).toEqual([403, { error: "signature_required", capability: "global" }])
  const signed = await send("PATCH", `/api/agents/${agentId}`, { name: "Iris Dois" }, true)
  expect(signed.status).toBe(200)
  expect(((await signed.json()) as { name: string }).name).toBe("Iris Dois")
  expect((await send("PATCH", `/api/chats/${chatId}`, { access: "full" })).status).toBe(403) // the agents' reach in it
  expect((await send("PATCH", `/api/chats/${chatId}`, { access: "full" }, true)).status).toBe(200)
  expect((await send("PATCH", "/api/team", { name: "Loja Aurora" })).status).toBe(403)
  expect((await send("PATCH", "/api/team", { name: "Loja Aurora" }, true)).status).toBe(200)
})

test("creating a chat with its own access is signed, as changing it is: nothing is created unsigned (QA D1)", async () => {
  const chats = async () => ((await (await send("GET", "/api/chats")).json()) as Array<{ id: string }>).length
  const before = await chats()
  for (const extra of [{ access: "full" }, { accountId: null }]) {
    const unsigned = await send("POST", "/api/chats", { projectId: null, agentIds: [agentId], model: "claude-cli/sonnet", ...extra })
    expect([unsigned.status, await unsigned.json()]).toEqual([403, { error: "signature_required", capability: "global" }])
  }
  expect(await chats()).toBe(before)
  const signed = await send("POST", "/api/chats", { projectId: null, agentIds: [agentId], model: "claude-cli/sonnet", access: "full" }, true)
  expect(signed.status).toBe(200)
  expect(((await signed.json()) as { access: string | null }).access).toBe("full")
  expect(await chats()).toBe(before + 1)
})

test("a memory for a project is signed from the start, not only when moved there (QA D4)", async () => {
  const project = (await (await send("POST", "/api/projects", { name: "Vitrine", brief: "" })).json()) as { id: string }
  const body = { scope: `project:${project.id}`, kind: "fact", title: "", text: "Deploy às sextas" }
  const unsigned = await send("POST", "/api/memories", body)
  expect([unsigned.status, await unsigned.json()]).toEqual([403, { error: "signature_required", capability: "global" }])
  expect((await send("POST", "/api/memories", body, true)).status).toBe(200)
})

test("a signature binds the body, the path and one use, and only the device's own key makes it", async () => {
  const path = `/api/agents/${agentId}`
  const headersFor = await phone.signed("PATCH", path, JSON.stringify({ name: "A" }))
  const tampered = await fetch(`${base}${path}`, { method: "PATCH", headers: { "content-type": "application/json", ...asPhone, ...headersFor }, body: JSON.stringify({ name: "B" }) })
  expect([tampered.status, await tampered.json()]).toEqual([403, { error: "bad_signature" }])
  const once = await phone.signed("PATCH", path, JSON.stringify({ name: "C" }))
  const again = () => fetch(`${base}${path}`, { method: "PATCH", headers: { "content-type": "application/json", ...asPhone, ...once }, body: JSON.stringify({ name: "C" }) })
  expect((await again()).status).toBe(200)
  expect((await again()).status).toBe(403) // the same signed request again
  const otherPath = await phone.signed("PATCH", "/api/team", JSON.stringify({ name: "C" }))
  expect((await fetch(`${base}${path}`, { method: "PATCH", headers: { "content-type": "application/json", ...asPhone, ...otherPath }, body: JSON.stringify({ name: "C" }) })).status).toBe(403)
  const byOtherKey = await computer.signed("PATCH", path, JSON.stringify({ name: "D" }), phone.id) // the computer's key, the phone's id
  expect((await fetch(`${base}${path}`, { method: "PATCH", headers: { "content-type": "application/json", ...asPhone, ...byOtherKey }, body: JSON.stringify({ name: "D" }) })).status).toBe(403)
})

test("a computer keeps working as before: its changes go unsigned, its approvals only through its signed route", async () => {
  expect((await fetch(`${base}/api/agents/${agentId}`, { method: "PATCH", headers: { "content-type": "application/json", ...asComputer }, body: JSON.stringify({ name: "Iris" }) })).status).toBe(200)
  const card = openCard()
  expect((await post(`/api/approvals/${card.approvalId}`, { approve: true }, asComputer)).status).toBe(404)
  expect(card.outcome()).toBeNull()
})

test("a terminal opens from a phone only on a signed socket", async () => {
  const path = `/api/terminals?chat=${chatId}&cols=80&rows=24`
  mkdirSync(join(dir, "runs", chatId), { recursive: true }) // the chat's own folder, where its shell starts
  expect(await opens(path, asComputer)).toBe(true) // a computer, as before
  expect(await opens(path, asPhone)).toBe(false)
  expect(await opens(path, { ...asPhone, ...(await phone.signed("GET", path)) })).toBe(true)
})

test("a phone drives the browser only from a socket it opened signed; unsigned it watches (S4)", async () => {
  const path = `/api/browser?chat=${chatId}`
  expect(await firstMessage(path, asPhone)).toMatchObject({ t: "state", mayControl: false })
  expect(await firstMessage(path, { ...asPhone, ...(await phone.signed("GET", path)) })).toMatchObject({ t: "state", mayControl: true })
  expect(await firstMessage(path, asComputer)).toMatchObject({ t: "state", mayControl: true }) // a computer, as before
})

test("memories from the phone, by the desktop's own calls: keep, discard, undo and forget are free; another owner is signed", async () => {
  const made = await send("POST", "/api/memories", { scope: "user", kind: "fact", title: "Respostas", text: "Prefere respostas curtas" })
  expect(made.status).toBe(200)
  const id = ((await made.json()) as { id: string }).id
  for (const state of ["forgotten", "active", "forgotten"]) expect([state, (await send("PATCH", `/api/memories/${id}`, { state })).status]).toEqual([state, 200])
  expect((await send("PATCH", `/api/memories/${id}`, { state: "active", text: "Prefere respostas bem curtas" })).status).toBe(200)
  const project = (await (await send("POST", "/api/projects", { name: "Loja", brief: "" })).json()) as { id: string } // work: no folder
  const moved = await send("PATCH", `/api/memories/${id}`, { scope: `project:${project.id}` })
  expect([moved.status, await moved.json()]).toEqual([403, { error: "signature_required", capability: "global" }])
  expect((await send("PATCH", `/api/memories/${id}`, { scope: `project:${project.id}` }, true)).status).toBe(200)
  expect((await send("DELETE", `/api/memories/${id}`)).status).toBe(403) // deleted for good: signed
})

test("the team computer's folders, to make a project from the phone: read, unsigned, only inside the roots, admins only", async () => {
  const top = await send("GET", "/api/folders")
  expect(top.status).toBe(200)
  expect(await top.json()).toMatchObject({ dir: projects, parent: null, roots: [projects], folders: [{ name: "loja", path: join(projects, "loja"), git: true }] })
  for (const outside of [join(disk, "fora"), `${projects}/../fora`, "/etc", dir]) {
    const refused = await send("GET", `/api/folders?dir=${encodeURIComponent(outside)}`)
    expect([outside, refused.status, await refused.json()]).toEqual([outside, 400, { _tag: "WorkspaceInvalid", reason: "forbidden" }])
  }
  expect((await send("GET", `/api/folders?dir=${encodeURIComponent(join(projects, ".ssh"))}`)).status).toBe(400) // hidden
  // A member can't create a project with a folder on the server, so doesn't list its folders either.
  const member = await device(issueCode(a.db, { role: "member" }).code, "phone", "Bia")
  const asMember = await member.bearer()
  const listed = await fetch(`${base}/api/folders`, { headers: asMember })
  expect([listed.status, await listed.json()]).toEqual([403, { error: "admins_only" }])
})

test("a project's folder on a team server: an admin's choice, inside the roots, by its real path (QA C1)", async () => {
  for (const d of ["app", "vitrine"]) mkdirSync(join(projects, d), { recursive: true })
  symlinkSync(join(disk, "fora"), join(projects, "atalho")) // a link inside the root that leads out
  // A member's computer (no signature in the way: a computer doesn't sign), and the owner's.
  const caio = await device(issueCode(a.db, { role: "member" }).code, "computer", "Caio")
  const caioPerson = (a.db.query("SELECT person_id FROM devices WHERE id = ?").get(caio.id) as { person_id: string }).person_id
  const call = (headers: Record<string, string>) => async (method: string, path: string, body: unknown) => {
    const res = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) })
    return [res.status, (await res.json()) as unknown] as [number, unknown]
  }
  const asOwner = call(asComputer)
  const asCaio = call(await caio.bearer())
  const FORBIDDEN: [number, unknown] = [400, { _tag: "WorkspaceInvalid", reason: "forbidden" }]
  const project = (path: string) => ({ name: "App", brief: "", path })

  // Creating: a member never picks the server's folder, not even inside the roots, nor clones into one.
  expect(await asCaio("POST", "/api/projects", project(join(projects, "app")))).toEqual(FORBIDDEN)
  expect(await asCaio("POST", "/api/projects", { name: "X", brief: "", repository: "https://example.com/x.git" })).toEqual(FORBIDDEN)
  expect((await asCaio("POST", "/api/projects", { name: "Sem pasta", brief: "" }))[0]).toBe(200) // no folder: still theirs to make
  // An admin, outside the roots: refused, a link that leads out included; a clone's target too, before anything is cloned.
  for (const outside of [join(disk, "fora"), "/etc", join(projects, "atalho"), join(projects, ".ssh"), dir])
    expect([outside, ...(await asOwner("POST", "/api/projects", project(outside)))]).toEqual([outside, ...FORBIDDEN])
  expect(await asOwner("POST", "/api/projects", { name: "X", brief: "", repository: "https://example.com/x.git", path: join(disk, "fora", "x") })).toEqual(FORBIDDEN)
  // An admin, inside: made.
  const [status, made] = await asOwner("POST", "/api/projects", project(join(projects, "app")))
  expect([status, (made as { path: string }).path]).toEqual([200, join(projects, "app")])
  const id = (made as { id: string }).id

  // Changing it: the member (now in the project) can't move it; sending the folder it has, with a new name, is fine.
  expect((await asOwner("PUT", `/api/team/projects/${id}/members`, { personId: caioPerson, member: true }))[0]).toBe(200)
  expect(await asCaio("PATCH", `/api/projects/${id}`, { path: join(projects, "vitrine") })).toEqual(FORBIDDEN)
  expect(await asCaio("PATCH", `/api/projects/${id}`, { path: join(disk, "fora") })).toEqual(FORBIDDEN)
  const renamed = await asCaio("PATCH", `/api/projects/${id}`, { name: "App 2", brief: "", path: join(projects, "app") }) // the desktop's settings
  expect([renamed[0], (renamed[1] as { name: string }).name]).toEqual([200, "App 2"])
  for (const outside of [join(disk, "fora"), join(projects, "atalho"), "/etc"])
    expect([outside, ...(await asOwner("PATCH", `/api/projects/${id}`, { path: outside }))]).toEqual([outside, ...FORBIDDEN])
  const moved = await asOwner("PATCH", `/api/projects/${id}`, { path: join(projects, "vitrine") })
  expect([moved[0], (moved[1] as { path: string }).path]).toEqual([200, join(projects, "vitrine")])
})

test("the folders lent to an agent's computer on a team server: an admin's choice, inside the roots; a member keeps what is lent", async () => {
    const dora = await device(issueCode(a.db, { role: "member" }).code, "computer", "Dora")
  const call = (headers: Record<string, string>) => async (method: string, path: string, body: unknown) => {
    const res = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) })
    return [res.status, (await res.json()) as { _tag?: string; message?: string; id: string; permissions: { lent?: string[] } }] as const
  }
  const asOwner = call(asComputer)
  const asDora = call(await dora.bearer())
  const lending = (...lent: string[]) => ({ permissions: { web: false, browser: false, grants: {}, always: [], computer: "container", lent } })
  const profile = { name: "Lena", instructions: "x", model: "x/y" }
  const [refused, why] = await asDora("POST", "/api/agents", { ...profile, ...lending(join(homedir(), "someone")) })
  expect([refused, why._tag]).toEqual([403, "AdminsOnly"])
  const [made, agent] = await asDora("POST", "/api/agents", { ...profile, ...lending() })
  expect(made).toBe(200)
  const patch = `/api/agents/${agent.id}`
  expect((await asDora("PATCH", patch, lending(join(projects, "loja"))))[0]).toBe(403)
  expect((await asOwner("PATCH", patch, lending(disk)))[0]).toBe(400) // an admin too: only what may be lent

  // Lent by an admin: a member's save that sends it along isn't a choice, and one taken back isn't theirs to restore.
  const lent = (paths: string[]) => a.db.query("UPDATE agents SET permissions = ? WHERE id = ?").run(JSON.stringify(lending(...paths).permissions), agent.id)
  lent([join(projects, "loja")])
  const [kept, after] = await asDora("PATCH", patch, { title: "Sells", ...lending(join(projects, "loja")) })
  expect([kept, after.permissions.lent]).toEqual([200, [join(projects, "loja")]])
  expect((await asOwner("PATCH", patch, lending()))[0]).toBe(200)
  const versions = (await (await fetch(`${base}${patch}/versions`, { headers: asComputer })).json()) as Array<{ n: number; profile: { permissions?: { lent?: string[] } } }>
  const older = versions.find((v) => v.profile.permissions?.lent?.length)!
  expect((await asDora("POST", `${patch}/versions/${older.n}/restore`, {}))[0]).toBe(403)
  expect((await asOwner("POST", `${patch}/versions/${older.n}/restore`, {}))[0]).toBe(200)
})

test("removing another device is global; disconnecting this phone itself is work", async () => {
  const other = await send("DELETE", `/api/devices/${computer.id}`)
  expect([other.status, await other.json()]).toEqual([403, { error: "signature_required", capability: "global" }])
  expect((await fetch(`${base}/api/projects`, { headers: asComputer })).status).toBe(200) // still in
  expect((await send("DELETE", `/api/devices/${phone.id}`)).status).toBe(200)
})
