// Web access on a team server (spec 037), end to end: the real HTTP server with a web build folder. Static files and
// their limits, the browser's one-time-code sign-in and its cookie, CSRF, the Origin allow-list on HTTP and on socket
// upgrades, logout and revocation. A real listener on a free port; no engine, no provider.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test"
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunHttpServer } from "@effect/platform-bun"
import { Cause, Effect, Fiber, Layer, Stream } from "effect"
import { HttpRouter } from "effect/http"
import { Actor } from "#server/access/access"
import { Accounts } from "#server/accounts/accounts"
import { Audit } from "#server/access/audit"
import { addPerson, makeAuth, migrateAuth, type ZorelAuth } from "./auth"
import { BrowserService } from "#server/browser/browser"
import { DataDir, DbPath } from "#server/storage/data-dir"
import { Store } from "#server/db"
import { type ServerIdentity, serverIdentity } from "#server/devices/devices"
import { Engines } from "#server/engines"
import { AppLive } from "#server/main"
import { issueCode, peekCode } from "#server/devices/pairing"
import { Pricing } from "#server/accounts/pricing"
import { Runtime } from "#server/runtime"
import { Secrets } from "#server/secrets"
import { serverModeFrom } from "./server-mode"
import { serverRoutes } from "./server-routes"
import { Tools } from "#server/connectors/tools"
import { Workspace } from "#server/workspace/workspace"
import { serverReady } from "#server/fixtures/server-ready"
import { Connections } from "#server/connectors/connections"

setDefaultTimeout(60_000) // each sign-in is a real scrypt hash
const free = () => {
  const s = Bun.serve({ port: 0, fetch: () => new Response("") })
  const p = s.port as number
  void s.stop(true)
  return p
}
const port = free()
const base = `http://localhost:${port}`
const dir = mkdtempSync(join(tmpdir(), "zorel-web-"))
const webDir = join(dir, "web")
const dbPath = join(dir, "zorel.db")
const mode = () => serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: base, ZOREL_LISTEN: `127.0.0.1:${port}`, ZOREL_WEB_DIR: webDir, ZOREL_ALLOWED_ORIGINS: "http://localhost:5173", ZOREL_TRUSTED_PROXIES: "127.0.0.1,::1,::ffff:127.0.0.1" })!
let a: ZorelAuth
let identity: ServerIdentity
let stop = () => Promise.resolve()
const NoEngines = Layer.succeed(Engines, { run: () => Stream.empty } as never)

beforeAll(async () => {
  mkdirSync(join(webDir, "assets"), { recursive: true })
  writeFileSync(join(webDir, "index.html"), '<!doctype html><title>app</title><script type="module" src="/assets/index-AbCdEf12.js"></script>')
  writeFileSync(join(webDir, "assets", "index-AbCdEf12.js"), "console.log(1)")
  writeFileSync(join(webDir, "assets", "style.css"), "a{}")
  writeFileSync(join(webDir, "manifest.webmanifest"), "{}")
  writeFileSync(join(webDir, "page-frame.html"), "<!doctype html><script></script>")
  writeFileSync(join(webDir, ".env"), "SECRET=1")
  writeFileSync(join(dir, "secret.txt"), "outside the web folder")
  symlinkSync(join(dir, "secret.txt"), join(webDir, "link.txt"))
  const m = mode()
  a = makeAuth({ dbPath, secret: "t".repeat(43), mode: m })
  identity = await Effect.runPromise(serverIdentity(undefined, () => Effect.void))
  await Effect.runPromise(migrateAuth(a))
  const store = Store.layer(dbPath)
  const secrets = Layer.provideMerge(Secrets.memory(), store)
  const core = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(NoEngines, Tools.layer), secrets), DataDir.layer(dir), DbPath.layer(dbPath))
  const services = Layer.mergeAll(Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed({}), Audit.layer, Connections.layer, BrowserService.layer), core)), Actor.local)
  const server = AppLive(serverRoutes(m, a, identity)).pipe(HttpRouter.serve, Layer.provide(services), Layer.provide(BunHttpServer.layer({ port, hostname: "127.0.0.1" })))
  let failed = ""
  const fiber = Effect.runFork(Layer.launch(server).pipe(Effect.tapCause((c) => Effect.sync(() => (failed = Cause.pretty(c))))))
  stop = () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => undefined)
  // Routes register after the listener answers and the store migrates after that: wait for both (server-ready.ts). `approvals` is the last table the tests read.
  await serverReady(base, { paths: ["/api/server"], migrated: () => a.db.query("SELECT 1 FROM approvals LIMIT 1").get(), failed: () => failed })
}, 20_000)
afterAll(() => stop())

const ORIGIN = { origin: base }
const PW = "correct-horse-staple-7"
let hits = 0
// Every request comes from its own "address" (the server trusts the loopback proxy's X-Forwarded-For here), so the
// per-address limits only meet the tests that mean to.
const ip = () => `10.1.${Math.floor(++hits / 250)}.${hits % 250}`
const post = (path: string, fields: Record<string, string>, headers: Record<string, string> = ORIGIN, from = ip()) =>
  fetch(`${base}${path}`, { method: "POST", redirect: "manual", headers: { "content-type": "application/json", "x-forwarded-for": from, ...headers }, body: JSON.stringify(fields) })
// The error code a refused sign-in, sign-up or reset answers with (the app owns the words).
const errorOf = async (res: Response) => ((await res.json()) as { error?: string }).error
// What a browser holds after a sign-in: the cookie it was given, and the headers it would send with it.
function jarOf(res: Response) {
  const set = res.headers.get("set-cookie") ?? ""
  const cookie = set.split(";")[0] ?? ""
  return { res, set, cookie, jar: { cookie, ...ORIGIN } as Record<string, string>, change: { cookie, ...ORIGIN, "x-zorel-csrf": "1" } as Record<string, string> }
}
const joinWith = async (code: string, person: string, email: string, password = PW) => jarOf(await post("/join", { code, person, email, password }))
const signIn = async (email: string, password = PW, from = ip()) => jarOf(await post("/login", { email, password }, ORIGIN, from))
const ownerCode = () => issueCode(a.db, { role: "owner" }, 60 * 60 * 1000).code
const inviteCode = (role: "member" | "admin" = "member", email?: string) => issueCode(a.db, { role }, 60 * 60 * 1000, undefined, email).code
const api = (path: string, headers: Record<string, string>, method = "GET", body?: unknown) =>
  fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...headers }, ...(body !== undefined && { body: JSON.stringify(body) }) })
const idOf = async (who: { jar: Record<string, string> }) => ((await (await api("/api/web/session", who.jar)).json()) as { id: string }).id
const audited = (action: string) => (a.db.query("SELECT COUNT(*) AS n FROM audit_events WHERE action = ?").get(action) as { n: number }).n
const hold = (path: string, headers: Record<string, string>) => {
  const ws = new WebSocket(`ws://localhost:${port}${path}`, { headers } as unknown as string[])
  const opened = new Promise<boolean>((resolve) => {
    ws.onopen = () => resolve(true)
    ws.onerror = () => resolve(false)
  })
  const closed = new Promise<number>((resolve) => (ws.onclose = (e) => resolve(e.code)))
  return { opened, closed, within: (ms = 2000) => Promise.race([closed, Bun.sleep(ms).then(() => "open" as const)]), close: () => ws.close() }
}
const raw = async (request: string) => {
  let text = ""
  const done = Promise.withResolvers<void>()
  const s = await Bun.connect({
    hostname: "127.0.0.1",
    port,
    socket: {
      open: (c) => void c.write(request),
      data: (_, d) => {
        text += d.toString()
      },
      close: () => done.resolve(),
      error: () => done.resolve()
    }
  })
  setTimeout(() => s.end(), 1000)
  await done.promise
  return text
}
// A session's stored times, moved into the past (the column's type is whatever Better Auth keeps).
const age = (sessionUserId: string, col: "expiresAt" | "createdAt", ms: number) => {
  const row = a.db.query(`SELECT ${col} AS v FROM auth_sessions WHERE userId = ?`).get(sessionUserId) as { v: number | string }
  const to = Date.now() - ms
  a.db.query(`UPDATE auth_sessions SET ${col} = ? WHERE userId = ?`).run(typeof row.v === "number" ? to : new Date(to).toISOString(), sessionUserId)
}

test("static: the build with its types, cache rules and security headers; the SPA falls back; the API never does", async () => {
  const index = await fetch(`${base}/`)
  expect(index.status).toBe(200)
  expect(index.headers.get("content-type")).toBe("text/html;charset=utf-8")
  expect(index.headers.get("cache-control")).toBe("no-cache")
  const csp = index.headers.get("content-security-policy")!
  expect(csp).toContain("script-src 'self'")
  expect(csp).toContain("frame-ancestors 'none'")
  expect(csp).toContain(`connect-src 'self' ${base} ws://localhost:${port}`)
  expect(csp).not.toContain("*")
  expect(index.headers.get("x-content-type-options")).toBe("nosniff")
  expect(index.headers.get("referrer-policy")).toBe("same-origin")
  expect(index.headers.get("x-frame-options")).toBe("DENY")
  expect(await index.text()).toContain("<title>app</title>")

  const js = await fetch(`${base}/assets/index-AbCdEf12.js`)
  expect(js.headers.get("content-type")).toBe("text/javascript;charset=utf-8")
  expect(js.headers.get("cache-control")).toBe("public, max-age=31536000, immutable")
  const manifest = await fetch(`${base}/manifest.webmanifest`) // read signed out: a phone asks for it from the sign-in page
  expect([manifest.status, manifest.headers.get("content-type")]).toEqual([200, "application/manifest+json"])
  const css = await fetch(`${base}/assets/style.css`)
  expect(css.headers.get("content-type")).toBe("text/css;charset=utf-8")
  expect(css.headers.get("cache-control")).toBe("no-cache") // not hashed: always revalidated

  const frame = await fetch(`${base}/page-frame.html`) // where a page an agent wrote runs: its own scripts, no origin, no network
  const wall = frame.headers.get("content-security-policy")!
  expect(wall).toStartWith("sandbox allow-scripts allow-forms; default-src 'none'")
  expect(wall).toContain("connect-src 'none'")
  expect(wall).toContain("frame-ancestors 'self'")
  expect(wall).not.toContain("allow-same-origin")
  expect(frame.headers.get("x-frame-options")).toBeNull() // the app around it must be able to frame it

  const route = await fetch(`${base}/chat/abc123`) // a route of the app opened on reload
  expect(route.status).toBe(200)
  expect(await route.text()).toContain("<title>app</title>")
  expect((await fetch(`${base}/assets/missing-AbCdEf12.js`)).status).toBe(404) // a file with an extension is never the page
  expect((await fetch(`${base}/api/nothing`)).status).toBe(401) // the API needs a sign-in, whatever the path
  expect((await fetch(`${base}/api/server`)).status).toBe(200) // …and what's open stays open
})

test("static: no path leaves the folder (dots, encodings, NUL, backslash, hidden files, links pointing out)", async () => {
  for (const path of ["/%2e%2e/secret.txt", "/..%2fsecret.txt", "/%2e%2e%2fsecret.txt", "/assets/%2e%2e/%2e%2e/secret.txt", "/%252e%252e/secret.txt", "/assets/..%5c..%5csecret.txt", "/%00", "/.env", "/%2eenv", "/link.txt", "/.git/config"]) {
    const res = await fetch(`${base}${path}`)
    const body = await res.text()
    expect(body, path).not.toContain("outside the web folder")
    expect(body, path).not.toContain("SECRET=1")
    expect(res.status === 200 ? body.includes("<title>app</title>") : [404, 400].includes(res.status), path).toBe(true) // the page itself or nothing
  }
  // The literal dot segments, which fetch would tidy away.
  const literal = await raw(`GET /../secret.txt HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`)
  expect(literal).not.toContain("outside the web folder")
  const deep = await raw(`GET /assets/../../secret.txt HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`)
  expect(deep).not.toContain("outside the web folder")
})

test("join: no open registration; an invitation, a name, an address and a strong password; one use; bound to an address", async () => {
  const bare = await fetch(`${base}/login`, { redirect: "manual" })
  expect([bare.status, bare.headers.get("location")]).toEqual([303, "/join"]) // no owner yet: nobody to sign in, so the sign-up
  expect(await (await fetch(`${base}/auth/state`)).json()).toEqual({ firstRun: true })
  for (const kind of ["join", "reset"]) {
    const page = await fetch(`${base}/${kind}`) // the app's own routes: index.html with the normal headers
    expect(page.status).toBe(200)
    expect(page.headers.get("content-security-policy")).toContain("script-src 'self'")
    expect(page.headers.get("cache-control")).toBe("no-cache")
    expect(await page.text()).toContain("<title>app</title>")
  }
  expect((await fetch(`${base}/api/auth/sign-up/email`, { method: "POST", headers: { ...ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ name: "E", email: "e@x.test", password: PW }) })).status).toBe(401) // Better Auth's routes aren't mounted
  expect((await post("/join", { code: "AAAA-AAAA-AAAA", person: "Eve", email: "eve@x.test", password: PW })).status).toBe(401) // nothing to redeem
  expect(await fetch(`${base}/api/server`).then((r) => r.json())).toMatchObject({ needsOwner: true })

  const code = ownerCode()
  expect((await post("/join", { code, person: "Owner", email: "owner@x.test", password: PW }, {})).status).toBe(403) // a browser always sends an Origin
  expect((await post("/join", { code, person: "Owner", email: "owner@x.test", password: PW }, { origin: "https://evil.example" })).status).toBe(403)
  // The form encoding still works (a plain form post): the same refusals, the same codes.
  const urlencoded = await fetch(`${base}/join`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": ip(), ...ORIGIN }, body: new URLSearchParams({ code, person: "", email: "owner@x.test", password: PW }) })
  expect([urlencoded.status, await errorOf(urlencoded)]).toEqual([400, "name_needed"])
  const notJson = await fetch(`${base}/join`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip(), ...ORIGIN }, body: "{nope" })
  expect([notJson.status, await errorOf(notJson)]).toEqual([401, "code_invalid"]) // unreadable: every field empty
  expect(await errorOf(await post("/join", { code, person: "", email: "owner@x.test", password: PW }))).toBe("name_needed")
  expect(await errorOf(await post("/join", { code, person: "Owner", email: "not-an-address", password: PW }))).toBe("bad_email")
  expect(await errorOf(await post("/join", { code, person: "Owner", email: "owner@x.test", password: "short" }))).toBe("too_short")
  expect(await errorOf(await post("/join", { code, person: "Owner", email: "owner@x.test", password: "password1234" }))).toBe("too_common")
  expect(await errorOf(await post("/join", { code, person: "Owner", email: "owner@x.test", password: "owner@x.test-owner" }))).toBe("has_email")
  const owner = await joinWith(code, "Owner", "Owner@X.test") // none of those spent the code
  expect(owner.res.status).toBe(200)
  expect(await owner.res.json()).toEqual({ ok: true, name: "Owner" }) // the page greets them by it next time
  expect(owner.res.headers.get("cache-control")).toBe("no-store")
  expect(owner.set).toContain("HttpOnly")
  expect(owner.set).toContain("SameSite=Strict")
  expect(owner.set).toContain("Path=/")
  expect(owner.set).toContain("Max-Age=604800")
  expect(owner.set).not.toContain("Secure") // plain http on this machine only; https adds Secure and the __Host- name
  expect(owner.set).not.toContain("Domain")
  expect(owner.cookie.startsWith("zorel_session=")).toBe(true)
  expect((await post("/join", { code, person: "Again", email: "again@x.test", password: PW })).status).toBe(401) // once
  expect(await fetch(`${base}/api/server`).then((r) => r.json())).toMatchObject({ needsOwner: false })
  const email = (a.db.query("SELECT email FROM auth_users WHERE name = 'Owner'").get() as { email: string }).email
  expect(email).toBe("owner@x.test") // lower case, a real address, no placeholder
  expect((a.db.query("SELECT password FROM auth_accounts WHERE providerId = 'credential'").get() as { password: string }).password).not.toContain(PW) // hashed

  const me = await api("/api/web/session", owner.jar)
  expect(await me.json()).toMatchObject({ name: "Owner", role: "owner", via: "web" })
  expect(me.headers.get("cache-control")).toBe("no-store")
  expect((await api("/api/web/session", {})).status).toBe(401) // no cookie: the page shows /login
  expect((await api("/api/team", owner.jar)).status).toBe(200) // the team routes read the cookie too
  expect((await api("/api/projects", { cookie: "zorel_session=forged" })).status).toBe(401)
  expect((await api("/api/projects", { cookie: "better-auth.session_token=x", ...ORIGIN })).status).toBe(401) // ambient cookies mean nothing

  // An invitation made for one address refuses another, without being spent.
  const made = await api("/api/team/invitations", owner.change, "POST", { role: "member", email: "Bia@X.test" })
  const { code: bound, web: inviteUrl } = (await made.json()) as { code: string; web: string }
  expect(inviteUrl).toBe(`${base}/join?code=${bound}`)
  expect(await errorOf(await post("/join", { code: bound, person: "Bia", email: "other@x.test", password: PW }))).toBe("wrong_address")
  expect((await joinWith(bound, "Bia", "bia@x.test")).res.status).toBe(200)
  expect((await api("/api/team/invitations", owner.change, "POST", { role: "member", email: "nope" })).status).toBe(400)
  expect((await api("/api/team/invitations", owner.change, "POST", { role: "member" })).status).toBe(400) // the address comes first
})

test("sign-in: right and wrong password look the same; a lock keyed on the typed e-mail; a success releases it; failures are audited", async () => {
  const page = await fetch(`${base}/login`, { redirect: "manual" }) // an owner exists now: the app answers, no redirect
  expect([page.status, page.headers.get("content-security-policy")?.includes("script-src 'self'"), await page.text()]).toEqual([200, true, expect.stringContaining("<title>app</title>")])
  const bia = await signIn("bia@x.test")
  expect(bia.res.status).toBe(200)
  expect(await idOf(bia)).toBeTruthy()
  const wrong = await post("/login", { email: "bia@x.test", password: "not-the-password-1" })
  const unknown = await post("/login", { email: "nobody@x.test", password: "not-the-password-1" })
  expect([wrong.status, unknown.status]).toEqual([401, 401])
  expect([await errorOf(wrong), await errorOf(unknown)]).toEqual(["bad_login", "bad_login"]) // the same code for an unknown e-mail and a wrong password
  expect(wrong.headers.get("set-cookie")).toBeNull()
  expect((await post("/login", { email: "bia@x.test", password: "x".repeat(500) })).status).toBe(401) // too long is only wrong

  // Typos don't lock out the real person: a success releases the count.
  for (let i = 0; i < 3; i++) await post("/login", { email: "bia@x.test", password: "typo-typo-typo" })
  expect((await signIn("bia@x.test")).res.status).toBe(200)
  for (let i = 0; i < 4; i++) await post("/login", { email: "bia@x.test", password: "typo-typo-typo" })
  expect((await signIn("bia@x.test")).res.status).toBe(200)

  // Past the free tries the e-mail is locked, even for the right password, and a made-up e-mail locks the same way.
  const before = audited("web.sign_in_failed")
  let last = 0
  for (let i = 0; i < 6; i++) last = (await post("/login", { email: "bia@x.test", password: "typo-typo-typo" })).status
  expect(last).toBe(429)
  expect((await signIn("bia@x.test")).res.status).toBe(429)
  for (let i = 0; i < 6; i++) last = (await post("/login", { email: "ghost@x.test", password: "typo-typo-typo" })).status
  expect(last).toBe(429)
  expect((await signIn("owner@x.test")).res.status).toBe(200) // other people unaffected
  expect(audited("web.sign_in_failed")).toBeGreaterThan(before)
  expect(audited("web.locked")).toBe(2)
  expect(JSON.stringify(a.db.query("SELECT * FROM audit_events WHERE action LIKE 'web.%'").all())).not.toContain("typo-typo-typo") // never a password, never the e-mail

  // One address trying many e-mails is locked by its own count (X-Forwarded-For believed only from the trusted proxy).
  const same = ip()
  for (let i = 0; i < 24; i++) last = (await post("/login", { email: `g${i}@x.test`, password: "typo-typo-typo" }, ORIGIN, same)).status
  expect(last).toBe(429)
  expect((await signIn("owner@x.test", PW, ip())).res.status).toBe(200) // another address is fine
})

test("reset code: an admin makes it, it sets the password, ends every session, and gives a device-only person an e-mail", async () => {
  const owner = await signIn("owner@x.test")
  const bia = await signIn("bia@x.test", PW, ip()).catch(() => undefined)
  // Bia's e-mail is locked from the test above: she resets through a code, which also clears nothing but her password.
  const biaId = (a.db.query("SELECT id FROM auth_users WHERE email = 'bia@x.test'").get() as { id: string }).id
  const code = ((await (await api(`/api/team/members/${biaId}/code`, owner.change, "POST", {})).json()) as { code: string }).code
  expect((await post("/reset", { code, password: "weak" })).status).toBe(400)
  expect((await post("/reset", { code: inviteCode(), password: PW })).status).toBe(401) // an invitation isn't a reset code
  const done = await post("/reset", { code, password: "a-brand-new-passphrase-9" })
  expect(done.status).toBe(200)
  expect(await done.json()).toEqual({ ok: true, email: "bia@x.test" })
  expect(done.headers.get("set-cookie")).toBeNull()
  expect((await post("/reset", { code, password: "a-brand-new-passphrase-9" })).status).toBe(401) // once
  expect(audited("web.password_reset")).toBe(1)
  expect(bia === undefined || (await api("/api/projects", bia.jar)).status === 401).toBe(true)
  expect((await signIn("bia@x.test", PW, ip())).res.status).not.toBe(200) // the old password is gone (or the e-mail still locked)

  // A person a device brought in has only a placeholder: the reset code gives them an address and a password.
  const devOnly = await Effect.runPromise(addPerson(a, "Dev", "member"))
  const placeholder = (a.db.query("SELECT email FROM auth_users WHERE id = ?").get(devOnly) as { email: string }).email
  expect(placeholder.endsWith("@people.invalid")).toBe(true)
  const dcode = issueCode(a.db, { personId: devOnly }).code
  expect((await post("/reset", { code: dcode, password: PW })).status).toBe(400) // needs the e-mail
  expect((await post("/reset", { code: dcode, email: "owner@x.test", password: PW })).status).toBe(400) // taken
  expect((await post("/reset", { code: dcode, email: "dev@x.test", password: PW })).status).toBe(200)
  expect((await signIn("dev@x.test")).res.status).toBe(200)
})

test("CSRF: a cookie's change needs our header and this site; a bearer isn't ambient; the Origin list is exact", async () => {
  const boss = await joinWith(inviteCode("admin"), "Boss", "boss@x.test")
  const invite = (headers: Record<string, string>) => api("/api/team/invitations", headers, "POST", { role: "member", email: "new@x.test" })
  expect((await invite(boss.jar)).status).toBe(403) // no x-zorel-csrf
  expect(await (await invite(boss.jar)).json()).toEqual({ error: "csrf" })
  expect((await invite({ cookie: boss.cookie })).status).toBe(403) // no Origin at all
  expect((await invite({ ...boss.change, "sec-fetch-site": "cross-site" })).status).toBe(403)
  expect((await invite({ ...boss.change, origin: "http://localhost:5173", "sec-fetch-site": "same-site" })).status).toBe(403) // a named origin may open sockets, not change things with the cookie
  expect((await invite({ ...boss.change, origin: "https://evil.example" })).status).toBe(403)
  expect((await invite({ ...boss.change, "sec-fetch-site": "same-origin" })).status).toBe(200)
  expect((await api("/api/projects", { ...boss.jar, "sec-fetch-site": "cross-site" })).status).toBe(403)
  expect((await api("/api/projects", { ...boss.jar, "sec-fetch-site": "same-site" })).status).toBe(403)
  expect((await api("/api/projects", { cookie: boss.cookie, "sec-fetch-site": "none" })).status).toBe(200) // typed into the address bar
  expect((await api("/api/projects", { ...boss.jar, origin: "https://evil.example" })).status).toBe(403)
  expect((await api("/api/projects", { cookie: boss.cookie })).status).toBe(200) // a same-origin GET has no Origin
})

test("sockets: the cookie opens /rpc and the browser socket from this origin or a named one, never another; logout closes them", async () => {
  const who = await joinWith(inviteCode("admin"), "Sockets", "sockets@x.test")
  const agent = (await (await api("/api/agents", who.change, "POST", { name: "Sockets agent", instructions: "", model: "claude-cli/sonnet" })).json()) as { id: string }
  const chat = (await (await api("/api/chats", who.change, "POST", { projectId: null, agentIds: [agent.id], model: "claude-cli/sonnet" })).json()) as { id: string }
  const own = hold("/rpc", { cookie: who.cookie, origin: base })
  const named = hold("/rpc", { cookie: who.cookie, origin: "http://localhost:5173" })
  const evil = hold("/rpc", { cookie: who.cookie, origin: "https://evil.example" })
  const none = hold("/rpc", { cookie: who.cookie }) // a browser always sends one
  const anon = hold("/rpc", { origin: base })
  const panel = hold(`/api/browser?chat=${chat.id}`, { cookie: who.cookie, origin: base })
  const terminal = hold(`/api/terminals?chat=${chat.id}`, { cookie: who.cookie, origin: "https://evil.example" })
  const terminalNoOrigin = hold(`/api/terminals?chat=${chat.id}`, { cookie: who.cookie })
  expect([await own.opened, await named.opened, await panel.opened]).toEqual([true, true, true])
  expect([await evil.opened, await none.opened, await anon.opened, await terminal.opened, await terminalNoOrigin.opened]).toEqual([false, false, false, false, false])
  const out = await api("/api/web/logout", who.change, "POST", {})
  expect(out.status).toBe(200)
  expect(out.headers.get("set-cookie")).toContain("Max-Age=0")
  expect(await own.within()).not.toBe("open") // /rpc is cut by the guard (a plain close); the browser socket says why
  expect(await panel.within()).toBe(4401)
  expect((await api("/api/projects", who.jar)).status).toBe(401)
  expect(await hold("/rpc", { cookie: who.cookie, origin: base }).opened).toBe(false)
  named.close()
})

test("sessions: sign out everywhere, idle and absolute ends, a changed password, removal; members keep to their routes", async () => {
  const logout = (h: Record<string, string>, body: unknown = {}) => api("/api/web/logout", h, "POST", body)
  const one = await signIn("boss@x.test")
  const two = await signIn("boss@x.test")
  expect((await logout(one.jar)).status).toBe(403) // csrf
  expect((await logout(one.change, { all: true })).status).toBe(200)
  expect((await api("/api/projects", one.jar)).status).toBe(401)
  expect((await api("/api/projects", two.jar)).status).toBe(401) // every browser of the person

  const ana = await joinWith(inviteCode(), "Ana", "ana@x.test")
  const anaId = await idOf(ana)
  age(anaId, "expiresAt", 1000) // idle past its end
  expect((await api("/api/projects", ana.jar)).status).toBe(401)
  const ana2 = await signIn("ana@x.test")
  age(await idOf(ana2), "createdAt", 8 * 24 * 60 * 60 * 1000) // older than a week, though used just now
  expect((await api("/api/projects", ana2.jar)).status).toBe(401)

  // A password change needs the current one, is limited, ends the person's other sessions and keeps this one.
  const cat = await joinWith(inviteCode(), "Cat", "cat@x.test")
  const cat2 = await signIn("cat@x.test")
  const change = (current: string, next: string, h = cat.change) => api("/api/web/password", h, "POST", { current, next })
  expect((await change("wrong-current-pass", "another-long-passphrase-1")).status).toBe(403)
  expect((await change(PW, "short")).status).toBe(400)
  expect((await api("/api/web/password", cat.jar, "POST", { current: PW, next: "another-long-passphrase-1" })).status).toBe(403) // csrf
  const catHolds = hold("/rpc", { cookie: cat2.cookie, origin: base })
  expect(await catHolds.opened).toBe(true)
  expect((await change(PW, "another-long-passphrase-1")).status).toBe(200)
  expect((await api("/api/projects", cat.jar)).status).toBe(200)
  expect((await api("/api/projects", cat2.jar)).status).toBe(401)
  expect(await catHolds.within()).not.toBe("open")
  expect((await signIn("cat@x.test")).res.status).toBe(401)
  expect((await signIn("cat@x.test", "another-long-passphrase-1")).res.status).toBe(200)
  for (let i = 0; i < 6; i++) await change("wrong-current-pass", "another-long-passphrase-2") // guessing from a stolen session
  expect((await change("another-long-passphrase-1", "another-long-passphrase-2")).status).toBe(429)

  // A browser holds no device key, so a code for another device (a phone) asks for the password again, limited like the changes.
  const pairer = await joinWith(inviteCode(), "Pia", "pia@x.test")
  const pair = (password: string, body: Record<string, unknown> = {}) => api("/api/web/pair", pairer.change, "POST", { password, ...body })
  expect((await pair("wrong-password-here")).status).toBe(403)
  expect((await api("/api/web/pair", pairer.jar, "POST", { password: PW })).status).toBe(403) // csrf
  expect((await pair(PW, { verify: true })).status).toBe(200) // only checked: no code made
  const offer = (await (await pair(PW, { name: "Pia's phone" })).json()) as { code: string; qr: string; link: string }
  expect(offer.code.length).toBeGreaterThan(5)
  expect(JSON.parse(offer.qr)).toMatchObject({ code: offer.code, url: base })
  for (let i = 0; i < 6; i++) await pair("wrong-password-here") // guessing from a stolen session
  expect((await pair(PW)).status).toBe(429)

  // Authorization, not only authentication: a member is refused admin routes; a removed person's cookie is dead at once.
  const dan = await joinWith(inviteCode(), "Dan", "dan@x.test")
  expect((await api("/api/audit", dan.jar)).status).toBe(403)
  expect((await api("/api/team/invitations", dan.change, "POST", { role: "member" })).status).toBe(403)
  const chief = await joinWith(inviteCode("admin"), "Chief", "chief@x.test")
  expect((await api(`/api/team/members/${await idOf(dan)}`, chief.change, "DELETE")).status).toBe(200)
  expect((await api("/api/projects", dan.jar)).status).toBe(401)
  expect((await signIn("dan@x.test")).res.status).toBe(401)
})

test("every browser is a device (spec 037): created at sign-in, listed with the others, revoked by its person or an admin, ended by logout", async () => {
  const eve = await joinWith(inviteCode(), "Eve", "eve@x.test")
  const gus = await joinWith(inviteCode(), "Gus", "gus@x.test")
  const admin = await signIn("chief@x.test")
  const chrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
  const mine = jarOf(await post("/login", { email: "eve@x.test", password: PW }, { ...ORIGIN, "user-agent": chrome }))
  type Row = { id: string; personId: string; name: string; kind: string; state: string; createdAt: number; usedAt: number | null }
  const list = async (h: Record<string, string>) => ((await (await api("/api/devices", h)).json()) as { devices: Row[] }).devices
  const evesBrowsers = (await list(mine.jar)).filter((d) => d.kind === "browser")
  expect(evesBrowsers.map((d) => d.name).sort()).toEqual(["Browser", "Chrome on macOS"]) // the join's (no User-Agent from fetch) and this one
  const chromeDevice = evesBrowsers.find((d) => d.name === "Chrome on macOS")!
  expect(chromeDevice).toMatchObject({ state: "active", usedAt: expect.any(Number), createdAt: expect.any(Number) })
  expect(audited("device.created")).toBeGreaterThan(0)
  expect((await list(gus.jar)).some((d) => d.id === chromeDevice.id)).toBe(false) // another member sees none of Eve's
  expect((await api(`/api/devices/${chromeDevice.id}`, gus.change, "DELETE")).status).toBe(404) // nor revokes it
  expect((await api(`/api/devices/${chromeDevice.id}`, gus.change, "PATCH", { name: "mine now" })).status).toBe(404)
  expect((await list(admin.jar)).some((d) => d.id === chromeDevice.id)).toBe(true) // an admin sees everyone's
  expect((await api(`/api/devices/${chromeDevice.id}`, mine.change, "PATCH", { name: "Work laptop" })).status).toBe(200)
  expect((await list(mine.jar)).find((d) => d.id === chromeDevice.id)?.name).toBe("Work laptop")
  // A browser has no key: it can't ask for a device session.
  expect((await api(`/api/devices/${chromeDevice.id}/session`, {}, "POST", { timestamp: Date.now(), nonce: "n".repeat(20), signature: "x" })).status).toBe(403)

  // It can decide (it is a person's session, not a key-bound device), and holds a socket the revoke closes.
  const socket = hold("/rpc", { cookie: mine.cookie, origin: base })
  expect(await socket.opened).toBe(true)
  expect((await api(`/api/devices/${chromeDevice.id}`, admin.change, "DELETE")).status).toBe(200) // an admin revokes it
  expect(await socket.within()).not.toBe("open")
  expect((await api("/api/projects", mine.jar)).status).toBe(401) // its session died at once
  expect((await list(admin.jar)).some((d) => d.id === chromeDevice.id)).toBe(false)
  expect(audited("device.revoked")).toBeGreaterThan(0)
  expect((await signIn("eve@x.test")).res.status).toBe(200) // not locked out of the account: sign in again

  // Logout ends this browser's device; sign out everywhere ends all of the person's browsers; key-bound devices stay.
  const b1 = await signIn("gus@x.test")
  const b2 = await signIn("gus@x.test")
  const before = (await list(b1.jar)).filter((d) => d.kind === "browser").length
  expect((await api("/api/web/logout", b1.change, "POST", {})).status).toBe(200)
  expect((await list(b2.jar)).filter((d) => d.kind === "browser").length).toBe(before - 1)
  expect((await api("/api/web/logout", b2.change, "POST", { all: true })).status).toBe(200)
  const again = await signIn("gus@x.test")
  expect(again.res.status).toBe(200)
  expect((await list(again.jar)).filter((d) => d.kind === "browser")).toHaveLength(1) // only the new one is left
})

test("the public link limit is per client address behind the trusted proxy, not per proxy (finding 4)", async () => {
  const open = (from: string) => fetch(`${base}/api/public/artifacts/nothing-here`, { headers: { "x-forwarded-for": from } }).then((r) => r.status)
  const noisy = ip()
  for (let i = 0; i < 240; i++) await open(noisy)
  expect(await open(noisy)).toBe(429)
  expect(await open(ip())).toBe(404) // another client behind the same proxy is not shut out
})

test("sign-up: a page closed halfway never spends the invitation with nobody signed in", async () => {
  const joined = (email: string) =>
    a.db.query("SELECT d.id FROM auth_users u JOIN auth_members m ON m.userId = u.id JOIN devices d ON d.person_id = u.id AND d.kind = 'browser' WHERE u.email = ?").get(email)
  let spent = 0
  for (const wait of [5, 15, 30, 45, 60]) {
    const code = inviteCode()
    const email = `gone-${wait}@example.com`
    const gone = new AbortController()
    const asked = fetch(`${base}/join`, { method: "POST", signal: gone.signal, headers: { "content-type": "application/json", "x-forwarded-for": ip(), ...ORIGIN }, body: JSON.stringify({ code, person: "Gone", email, password: PW }) }).catch(() => undefined)
    await Bun.sleep(wait)
    gone.abort()
    await asked
    await Bun.sleep(400) // what had started goes on
    if (peekCode(a.db, code)) continue // not spent: the link still works
    spent++
    for (let i = 0; i < 100 && !joined(email); i++) await Bun.sleep(50) // and ends, later on a busy machine
    expect(joined(email), `left after ${wait} ms`).toBeTruthy()
  }
  expect(spent).toBeGreaterThan(0) // at least one left with the code already spent
})

test("web profile: photo belongs to the account and recent usage is personal", async () => {
  const pat = await joinWith(inviteCode(), "Pat", "profile-pat@x.test")
  const sam = await joinWith(inviteCode(), "Sam", "profile-sam@x.test")
  const patId = await idOf(pat)
  const samId = await idOf(sam)
  const now = Date.now()
  a.db.query("INSERT INTO chats (id, owner_id, title, model, created_at) VALUES (?, ?, ?, ?, ?)").run("profile-usage-test", patId, "Usage test", "test", now)
  const turn = a.db.query(`
    INSERT INTO turns (id, chat_id, person_id, model, state, created_at, input_tokens, output_tokens, cost, message_id)
    VALUES (?, 'profile-usage-test', ?, 'test', ?, ?, ?, ?, ?, ?)
  `)
  turn.run("profile-pat-priced", patId, "completed", now, 100, 25, 0.02, "reply")
  turn.run("profile-pat-unpriced", patId, "failed", now, 40, 0, null, null)
  turn.run("profile-sam", samId, "completed", now, 200, 1, 0.05, "other")
  turn.run("profile-automatic", null, "completed", now, 900, 0, 0.1, null)
  turn.run("profile-too-old", patId, "completed", now - 400 * 86_400_000, 900, 0, 0.1, null)
  turn.run("profile-running", patId, "running", now, 900, 0, null, null)
  const read = async (session: ReturnType<typeof jarOf>) => (await api("/api/web/profile", session.jar)).json()
  const path = "/api/web/profile/photo"
  const photo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRysAAAAASUVORK5CYII="

  expect((await api(path, pat.jar, "PUT", { photo })).status).toBe(403)
  expect((await api(path, pat.change, "PUT", { photo: "data:image/svg+xml,<svg/>" })).status).toBe(400)
  expect((await api(path, pat.change, "PUT", { photo, personId: samId })).status).toBe(200)
  const profile = await read(pat)
  expect(profile).toMatchObject({ name: "Pat", photo, usage: { tokens: 165, replies: 1, estimatedCost: 0.02, unpricedTokens: 40, peakTokens: 165, activeDays: 1, currentStreak: 1, longestStreak: 1, longestTurnMs: 0 } })
  expect(profile.usage.days).toHaveLength(365)
  expect(profile.usage.days.at(-1)?.tokens).toBe(165)
  expect(await read(sam)).toMatchObject({ name: "Sam", photo: null, usage: { tokens: 201 } })
  expect((await api(path, pat.change, "PUT", { photo: null })).status).toBe(200)
  expect(await read(pat)).toMatchObject({ photo: null })
})

test("notices: a browser keeps one subscription, on its own device; signing out ends it", async () => {
  const pat = await joinWith(inviteCode(), "Pat Push", "pat-push@example.com")
  const path = "/api/web/push"
  const kept = () => (a.db.query("SELECT COUNT(*) AS n FROM devices WHERE state = 'active' AND push_token IS NOT NULL").get() as { n: number }).n
  const subscription = { endpoint: "https://web.push.apple.com/x", keys: { p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString("base64url"), auth: Buffer.alloc(16, 1).toString("base64url") } }
  expect((await api(path, ORIGIN)).status).toBe(401)
  expect(Buffer.from(((await (await api(path, pat.jar)).json()) as { key: string }).key, "base64url")).toHaveLength(65)
  expect((await api(path, pat.jar, "PUT", { subscription })).status).toBe(403) // no CSRF header
  expect((await api(path, pat.change, "PUT", { subscription: { ...subscription, endpoint: "https://169.254.169.254/x" } })).status).toBe(400)
  expect(kept()).toBe(0)
  expect((await api(path, pat.change, "PUT", { subscription })).status).toBe(200)
  expect(kept()).toBe(1)
  // The same browser signed in again: the notice comes once, not twice.
  const again = await signIn("pat-push@example.com")
  expect((await api(path, again.change, "PUT", { subscription })).status).toBe(200)
  expect(kept()).toBe(1)
  expect((await api(path, again.change, "PUT", { subscription: null })).status).toBe(200)
  expect(kept()).toBe(0)
  expect((await api(path, again.change, "PUT", { subscription })).status).toBe(200)
  expect((await api("/api/web/logout", again.change, "POST", {})).status).toBe(200)
  expect(kept()).toBe(0)
})
