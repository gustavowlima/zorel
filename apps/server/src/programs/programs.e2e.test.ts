// Zorel's MCP server end to end (spec 064): a real server in server mode, a token made by a signed-in person, and the MCP
// SDK's own client, as Claude Code connects. Files go to their one-use address with a plain request, as curl sends them.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { BunHttpServer } from "@effect/platform-bun"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import { Cause, Effect, Fiber, Layer, Stream } from "effect"
import { HttpRouter } from "effect/http"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import * as XLSX from "xlsx"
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
import { serverRoutes } from "#server/server-mode/server-routes"
import { Tools } from "#server/connectors/tools"
import { Workspace } from "#server/workspace/workspace"

const port = await freePort()
const base = `http://localhost:${port}`
const mode = serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: base, ZOREL_LISTEN: `127.0.0.1:${port}`, ZOREL_MCP_URL: "https://mcp.example.com/mcp" })!
const dir = mkdtempSync(join(tmpdir(), "zorel-programs-"))
const dbPath = join(dir, "zorel.db")
const originBefore = process.env.ZOREL_ORIGIN
let a: ZorelAuth
let stop = () => Promise.resolve()
let ana: Record<string, string>
let bia: Record<string, string>

const post = (path: string, body: unknown, headers: Record<string, string> = {}) => fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) })

/** Someone joins from a computer: its key, the claim, a signed session. */
async function join_(code: string, person: string) {
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
  const { kty, crv, x, y } = await crypto.subtle.exportKey("jwk", keys.publicKey)
  const { deviceId } = (await (await post("/api/devices/claim", { code, name: "Laptop", person, publicKey: { kty, crv, x, y } })).json()) as { deviceId: string }
  const [timestamp, nonce] = [Date.now(), crypto.randomUUID()]
  const signature = Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, new TextEncoder().encode(`${deviceId}.session.${timestamp}.${nonce}`))).toString("base64url")
  const { token } = (await (await post(`/api/devices/${deviceId}/session`, { timestamp, nonce, signature })).json()) as { token: string }
  return { authorization: `Bearer ${token}` }
}

beforeAll(async () => {
  process.env.ZOREL_ORIGIN = base
  a = makeAuth({ dbPath, secret: "t".repeat(43), mode })
  const identity = await Effect.runPromise(serverIdentity(undefined, () => Effect.void))
  await Effect.runPromise(migrateAuth(a))
  const store = Store.layer(dbPath)
  const secrets = Layer.provideMerge(Secrets.memory(), store)
  const core = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(Layer.succeed(Engines, { run: () => Stream.empty } as never), Tools.layer), secrets), DataDir.layer(dir), DbPath.layer(dbPath))
  const services = Layer.mergeAll(Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed({}), Audit.layer, Connections.layer, BrowserService.layer), core)), Actor.local)
  const server = AppLive(serverRoutes(mode, a, identity)).pipe(HttpRouter.serve, Layer.provide(services), Layer.provide(BunHttpServer.layer({ port, hostname: "127.0.0.1" })))
  let failed = ""
  const fiber = Effect.runFork(Layer.launch(server).pipe(Effect.tapCause((c) => Effect.sync(() => (failed = Cause.pretty(c))))))
  stop = () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => undefined)
  await serverReady(base, { paths: ["/api/server"], migrated: () => a.db.query("SELECT 1 FROM programs LIMIT 1").get(), failed: () => failed })
  ana = await join_(issueCode(a.db, { role: "owner" }, 3_600_000).code, "Ana")
  bia = await join_(issueCode(a.db, { role: "member" }, 3_600_000).code, "Bia")
}, 30_000)
afterAll(async () => {
  await stop()
  if (originBefore === undefined) delete process.env.ZOREL_ORIGIN
  else process.env.ZOREL_ORIGIN = originBefore
  rmSync(dir, { recursive: true, force: true })
})

interface Made { program: { id: string; name: string; expiresAt: number | null; lastUsedAt: number | null }; token: string; url: string }
const make = async (who: Record<string, string>, over: object = {}) => (await (await post("/api/programs", { name: "Claude Code", write: true, days: 90, ...over }, who)).json()) as Made
const list = async (who: Record<string, string>) => (await (await fetch(`${base}/api/programs`, { headers: who })).json()) as Made["program"][]
async function connect(token: string) {
  const client = new Client({ name: "test", version: "1" })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }) as never)
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }>; isError?: boolean }
    return { text: r.content.map((c) => c.text).join("\n"), error: r.isError === true }
  }
  return { client, call }
}
type Caller = Awaited<ReturnType<typeof connect>>["call"]
const addressIn = (text: string) => /http\S+\/mcp\/files\/[\w-]+/.exec(text)![0]
const put = (url: string, body: BodyInit) => fetch(url, { method: "PUT", body }) // as curl -T: no Origin, no token
const send = async (call: Caller, args: Record<string, unknown>, body: BodyInit) => {
  const r = await put(addressIn((await call("zorel_file_send", args)).text), body)
  return { status: r.status, ...((await r.json()) as { artifact: string; kind: string; title: string; version: number; url: string; error?: string }) }
}
const versionIn = (text: string) => Number(/version:? (\d+)/i.exec(text)![1])
const saved = (id: string, n: number, who = ana) => fetch(`${base}/api/artifacts/${id}/bytes?v=${n}`, { headers: who })

test("a token shows once, opens /mcp and nothing else, and only its person lists or revokes it", async () => {
  const made = await make(ana)
  expect(made.url).toBe(`${base}/mcp`)
  expect(made.token).toMatch(/^zorel_mcp_[\w-]{43}$/)
  const row = a.db.query("SELECT * FROM programs WHERE id = ?").get(made.program.id)
  expect(JSON.stringify(row)).not.toContain(made.token)
  expect(JSON.stringify(await list(ana))).not.toContain("zorel_mcp_")
  const { client } = await connect(made.token)
  expect((await client.listTools()).tools.length).toBeGreaterThan(15)
  expect((await list(ana)).find((p) => p.id === made.program.id)?.lastUsedAt).toBeNumber()
  // Not a session: the rest of the server does not know it.
  for (const path of ["/api/artifacts", "/api/programs", "/api/chats", "/api/team"]) expect((await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${made.token}` } })).status).toBe(401)
  // A session is not a program's token either.
  expect((await post("/mcp", {}, ana)).status).toBe(401)
  expect((await post("/mcp", {}, { authorization: "Bearer zorel_mcp_x" })).status).toBe(401)
  expect((await fetch(`${base}/mcp`)).status).toBe(405)
  const none = await post("/mcp", {})
  expect([none.status, none.headers.get("www-authenticate")]).toEqual([401, "Bearer"])

  const revoke = (who: Record<string, string>) => fetch(`${base}/api/programs/${made.program.id}`, { method: "DELETE", headers: who })
  expect(await list(bia)).toEqual([])
  expect((await revoke(bia)).status).toBe(404)
  expect((await revoke(ana)).status).toBeLessThan(300)
  expect((await post("/mcp", {}, { authorization: `Bearer ${made.token}` })).status).toBe(401) // at once
  expect(a.db.query("SELECT action FROM audit_events WHERE target_id = ? ORDER BY at").all(made.program.id)).toEqual([{ action: "program.created" }, { action: "program.revoked" }])
})

test("an expired token, and one of somebody no longer on the team, open nothing", async () => {
  const made = await make(ana, { days: null })
  expect(made.program.expiresAt).toBeNull()
  const at = () => post("/mcp", {}, { authorization: `Bearer ${made.token}` }).then((r) => r.status)
  expect(await at()).not.toBe(401)
  a.db.query("UPDATE programs SET expires_at = ? WHERE id = ?").run(Date.now() - 1, made.program.id)
  expect(await at()).toBe(401)
  a.db.query("UPDATE programs SET expires_at = NULL, person_id = 'gone' WHERE id = ?").run(made.program.id)
  expect(await at()).toBe(401)
})

test("Markdown becomes a document whose first version is the file, byte for byte; sending again is a new version", async () => {
  const { call } = await connect((await make(ana)).token)
  const text = "# Plano\n\nAção *um* — 100%\n\n| a | b |\n| - | - |\n| 1 | 2 |\n"
  const sent = await send(call, { name: "Plano de lançamento.md" }, text)
  expect(sent).toMatchObject({ status: 201, kind: "document", title: "Plano de lançamento", version: 1 })
  expect(sent.url).toBe(`${base}/#/artifacts/${sent.artifact}`)
  expect(await (await saved(sent.artifact, 1)).text()).toBe(text)
  const read = await call("zorel_doc_read", { artifact: sent.artifact })
  expect(read.text).toContain("Plano")

  // Without the artifact, the same title is asked about instead of doubled.
  const twin = await call("zorel_file_send", { name: "Plano de lançamento.md" })
  expect([twin.error, twin.text.includes(sent.artifact)]).toEqual([true, true])
  expect((await call("zorel_file_send", { name: "Plano de lançamento.md", separate: true })).error).toBe(false)

  const version = versionIn((await call("zorel_artifact_read", { artifact: sent.artifact })).text)
  const again = await send(call, { name: "outro.md", artifact: sent.artifact, version }, "# Plano dois\n")
  expect(again).toMatchObject({ status: 201, artifact: sent.artifact, title: "Plano de lançamento" })
  expect(again.version).toBeGreaterThan(1)
  expect((await call("zorel_doc_read", { artifact: sent.artifact })).text).toContain("Plano dois")
  expect(await (await saved(sent.artifact, 1)).text()).toBe(text) // the first one is still there
  // The version read before that is old now.
  const stale = await send(call, { name: "outro.md", artifact: sent.artifact, version }, "# Tarde demais\n")
  expect([stale.status, stale.error?.includes("changed")]).toEqual([400, true])
  expect((await call("zorel_doc_read", { artifact: sent.artifact })).text).toContain("Plano dois")
})

test("a CSV or an Excel file becomes a sheet and its original is kept, exact", async () => {
  const { call } = await connect((await make(ana)).token)
  const csv = "cod;nome;valor\n007;Ação;1.5\n+55;b;2\n"
  const sheet = await send(call, { name: "estoque.csv" }, csv)
  expect(sheet).toMatchObject({ status: 201, kind: "sheet", title: "estoque" })
  const cells = (await call("zorel_sheet_read", { artifact: sheet.artifact, range: "A1:C3" })).text
  for (const word of ["007", "Ação", "+55", "1.5"]) expect(cells).toContain(word)
  const found = (await (await fetch(`${base}/api/artifacts?q=estoque.csv`, { headers: ana })).json()) as Array<{ id: string; title: string }>
  const original = found.find((m) => m.title === "estoque.csv")!
  expect(await (await saved(original.id, 1)).text()).toBe(csv)
  // Beside the sheet, not a second thing in the library.
  expect(((await (await fetch(`${base}/api/artifacts`, { headers: ana })).json()) as Array<{ id: string }>).map((m) => m.id)).not.toContain(original.id)

  const book = XLSX.utils.book_new()
  const page = XLSX.utils.aoa_to_sheet([["q", 2], ["p", 3]])
  page.C1 = { t: "n", f: "B1*B2", v: 6 }
  page["!ref"] = "A1:C2"
  XLSX.utils.book_append_sheet(book, page, "Vendas")
  const xlsx = await send(call, { name: "vendas.xlsx" }, new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer))
  expect(xlsx).toMatchObject({ status: 201, kind: "sheet" })
  expect((await call("zorel_sheet_read", { artifact: xlsx.artifact, range: "Vendas!A1:C2", formulas: true })).text).toMatch(/6 \{=B1\*B2\}/)
  // Cut short is not a copy: more than a sheet holds is refused, and nothing is left behind.
  const before = (await list_(call)).length
  expect((await send(call, { name: "enorme.csv" }, "a\n".repeat(20_001))).error).toContain("20000 rows")
  expect((await send(call, { name: "quebrado.xlsx" }, "not a zip")).status).toBe(400)
  expect((await list_(call)).length).toBe(before)
})
const list_ = async (call: Caller) => (await call("zorel_artifact_list", {})).text.split("\n")

test("a page goes and comes back exact; the address works once", async () => {
  const { call } = await connect((await make(ana)).token)
  const html = "<!doctype html>\r\n<script>let a = '&amp;'</script>\u0000 fim"
  const address = addressIn((await call("zorel_file_send", { name: "painel.html" })).text)
  const page = (await (await put(address, html)).json()) as { artifact: string; kind: string; version: number }
  expect(page).toMatchObject({ kind: "html", version: 1 })
  expect((await put(address, "again")).status).toBe(400)

  const got = addressIn((await call("zorel_file_get", { artifact: page.artifact })).text)
  expect((await put(got, "not a way in")).status).toBe(400)
  const down = await fetch(got)
  expect([down.headers.get("content-disposition"), down.headers.get("x-content-type-options"), await down.text()]).toEqual(["attachment", "nosniff", html])
  expect((await fetch(got)).status).toBe(400)

  const next = await send(call, { name: "painel.html", artifact: page.artifact, version: 1 }, "<p>dois")
  expect(next).toMatchObject({ status: 201, artifact: page.artifact, version: 2 })
  expect((await send(call, { name: "painel.html", artifact: page.artifact, version: 2 }, "")).error).toContain("empty")
  expect((await call("zorel_file_send", { name: "painel.html", artifact: page.artifact, version: 1 })).error).toBe(false) // said when it arrives
  expect((await call("zorel_file_send", { name: "x.md", artifact: page.artifact, version: 2 })).error).toBe(true) // a document over a page
})

test("editing works on the live artifact, asks for the version read, and each edit is a version by the person", async () => {
  const { call } = await connect((await make(ana)).token)
  const id = /id ([\w-]+)/.exec((await call("zorel_artifact_create", { kind: "document", title: "Ata" })).text)![1]!
  const edit = (version: unknown, markdown: string) => call("zorel_doc_edit", { artifact: id, version, ops: [{ op: "append", markdown }] })
  expect((await edit(undefined, "x")).text).toContain("version is required")
  const v = versionIn((await call("zorel_doc_read", { artifact: id })).text)
  expect((await edit(v, "Primeiro")).error).toBe(false)
  const old = await edit(v, "Segundo")
  expect([old.error, old.text.includes("changed")]).toEqual([true, true])
  const versions = (await (await fetch(`${base}/api/artifacts/${id}/versions`, { headers: ana })).json()) as Array<{ n: number; authorType: string }>
  expect(versions.map((x) => [x.n, x.authorType]).sort()).toEqual([[1, "person"], [2, "person"]]) // "Created", then the edit

  const sheet = /id ([\w-]+)/.exec((await call("zorel_artifact_create", { kind: "sheet", title: "Contas" })).text)![1]!
  const sv = versionIn((await call("zorel_sheet_read", { artifact: sheet })).text)
  expect((await call("zorel_sheet_write", { artifact: sheet, version: sv, ops: [{ op: "set", range: "A1", value: "=1+2" }] })).error).toBe(false)
  expect((await call("zorel_sheet_read", { artifact: sheet, range: "A1:A1" })).text).toContain("3")

  const board = /id ([\w-]+)/.exec((await call("zorel_artifact_create", { kind: "board", title: "Ideias" })).text)![1]!
  const bv = versionIn((await call("zorel_board_read", { board })).text)
  expect((await call("zorel_board_add", { board, version: bv, items: [{ type: "note", text: "Oi" }] })).error).toBe(false)
  expect((await call("zorel_board_read", { board })).text).toContain("Oi")

  // Only a sheet can live inside a document.
  expect((await call("zorel_artifact_create", { kind: "board", title: "Solto", document: id })).error).toBe(true)
  expect((await call("zorel_artifact_create", { kind: "sheet", title: "Dentro", document: id })).error).toBe(false)
})

test("a read-only token cannot change anything, not even with an address asked before", async () => {
  const made = await make(ana, { write: false })
  const { client, call } = await connect(made.token)
  const names = (await client.listTools()).tools.map((t) => t.name).sort()
  expect(names).toEqual(["zorel_artifact_list", "zorel_artifact_read", "zorel_board_look", "zorel_board_read", "zorel_doc_read", "zorel_file_get", "zorel_sheet_read"])
  expect((await call("zorel_file_send", { name: "a.md" })).error).toBe(true)
  expect((await call("zorel_artifact_create", { kind: "document", title: "x" })).error).toBe(true)

  const writer = await make(ana)
  const address = addressIn((await (await connect(writer.token)).call("zorel_file_send", { name: "depois.md" })).text)
  await fetch(`${base}/api/programs/${writer.program.id}`, { method: "DELETE", headers: ana })
  const late = await put(address, "# x")
  expect([late.status, ((await late.json()) as { error: string }).error.includes("revoked")]).toEqual([400, true])
})

test("a program sees what its person sees, and nothing deletes, shares or runs", async () => {
  const mine = await connect((await make(ana)).token)
  const hers = await connect((await make(bia)).token)
  const doc = await send(hers.call, { name: "Notas da Bia.md" }, "# Só minha")
  expect((await mine.call("zorel_file_send", { name: "privado.html" })).error).toBe(false)
  const page = await send(mine.call, { name: "da-ana.html" }, "<p>ana")
  expect((await hers.call("zorel_artifact_read", { artifact: page.artifact })).text).toContain("not found")
  expect((await hers.call("zorel_file_get", { artifact: page.artifact })).text).toContain("not found")
  expect((await hers.call("zorel_file_send", { name: "da-ana.html", artifact: page.artifact, version: 1 })).text).toContain("not found")
  expect((await hers.call("zorel_artifact_list", {})).text).toContain(doc.artifact)
  expect((await hers.call("zorel_artifact_list", {})).text).not.toContain(page.artifact)
  // Ana lets Bia look: she reads, and is told she cannot change it.
  await fetch(`${base}/api/artifacts/${page.artifact}/share`, { method: "PUT", headers: { ...ana, "content-type": "application/json" }, body: JSON.stringify({ workspace: "view", agents: "none", rows: [] }) })
  expect((await hers.call("zorel_file_get", { artifact: page.artifact })).error).toBe(false)
  expect((await hers.call("zorel_file_send", { name: "da-ana.html", artifact: page.artifact, version: 1 })).text).toContain("view-only")

  const names = (await mine.client.listTools()).tools.map((t) => t.name)
  expect(names.filter((n) => /share|trash|bash|approve|shell|browser|vault/.test(n))).toEqual([])
  expect((await mine.call("zorel_artifact_share", { artifact: page.artifact })).error).toBe(true)
})

test("the public name of /mcp serves /mcp and its files, and nothing else of the server", async () => {
  const at = (path: string, init: RequestInit = {}) => fetch(`${base}${path}`, { ...init, headers: { ...(init.headers as Record<string, string>), host: "MCP.example.com" } })
  const { token } = await make(ana)
  const listed = await at("/mcp", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) })
  expect([listed.status, (await listed.text()).includes("zorel_file_send")]).toEqual([200, true])
  expect((await at("/mcp/files/none")).status).toBe(400)
  // Any other spelling of that name, or a name the server was never given, is no way around; nor is a header naming one it was.
  for (const host of ["mcp.example.com.", "mcp.example.com.:443", "stranger.example.com"]) expect([host, (await fetch(`${base}/api/server`, { headers: { host, "x-forwarded-host": new URL(base).host } })).status]).toEqual([host, 404])
  for (const path of ["/", "/api/server", "/api/artifacts", "/api/devices/claim", "/api/hooks/x", "/api/public/x", "/rpc", "/mcp/../api/server", "/mcp/files", "/mcpx"]) expect([path, (await at(path, { headers: ana })).status]).toEqual([path, 404])

  process.env.ZOREL_MCP_ORIGIN = "https://mcp.example.com"
  try {
    const made = await make(ana)
    expect(made.url).toBe("https://mcp.example.com/mcp")
    const { call } = await connect(made.token)
    expect((await call("zorel_file_send", { name: "x.md" })).text).toContain('"https://mcp.example.com/mcp/files/')
  } finally {
    delete process.env.ZOREL_MCP_ORIGIN
  }
})

test("guessing tokens from one address is slowed down, and a good token still gets in", async () => {
  const guess = () => post("/mcp", {}, { authorization: `Bearer zorel_mcp_${"x".repeat(43)}` })
  const statuses = new Set<number>()
  for (let i = 0; i < 35; i++) statuses.add((await guess()).status)
  expect([...statuses]).toEqual([401, 429])
  expect((await (await connect((await make(ana)).token)).client.listTools()).tools.length).toBeGreaterThan(15)
})
