// Web access (spec 037), the parts that need no server: password rules, the sign-in throttle, which file a URL names,
// and the new settings.
import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { browserName, normalizeEmail } from "./auth"
import { passwordProblem, throttle } from "./passwords"
import { serverModeFrom } from "./server-mode"
import { cacheOf, gzipFor, resolveStatic, securityHeaders } from "./web"
import { openPath } from "./server-routes"
import { adminCheck } from "@zorel/contracts/capabilities"

test("passwords: 12 to 128 characters, not common, not simple, not the e-mail's name", () => {
  expect(passwordProblem("short")).toBe("too_short")
  expect(passwordProblem(undefined)).toBe("too_short")
  expect(passwordProblem("x".repeat(129))).toBe("too_long")
  expect(passwordProblem("Password1234")).toBe("too_common")
  expect(passwordProblem("qwertyuiop12345")).toBeUndefined() // not in the list: the list is small on purpose
  expect(passwordProblem("aaaaaaaaaaaaab")).toBe("too_simple")
  expect(passwordProblem("maria.silva-2026!", "maria.silva@x.test")).toBe("has_email")
  expect(passwordProblem("correct-horse-staple-7", "bia@x.test")).toBeUndefined()
  expect(passwordProblem("a passphrase with spaces and ünïcode")).toBeUndefined()
})

test("throttle: free tries, a lock that grows, a success releases, the window forgets", () => {
  let now = 1_000_000
  const t = throttle(3, () => now)
  for (let i = 0; i < 3; i++) expect(t.fail("a").locked).toBe(false)
  expect(t.fail("a")).toEqual({ locked: true, justLocked: true })
  expect(t.locked("a")).toBe(true)
  expect(t.locked("b")).toBe(false) // per key
  now += 60_000 + 1
  expect(t.locked("a")).toBe(false) // the first lock was a minute
  expect(t.fail("a")).toEqual({ locked: true, justLocked: true }) // the next failure: two minutes
  expect(t.locked("a")).toBe(true)
  t.release("a")
  expect(t.locked("a")).toBe(false)
  t.fail("c")
  now += 16 * 60_000
  for (let i = 0; i < 3; i++) t.fail("c") // an old failure is forgotten with its window
  expect(t.locked("c")).toBe(false)
})

test("e-mails: trimmed and lower case; placeholders and nonsense aren't addresses; a browser is named from its User-Agent", () => {
  expect(normalizeEmail("  Ana@Example.COM ")).toBe("ana@example.com")
  expect(normalizeEmail("a@b")).toBeUndefined()
  expect(normalizeEmail("two words@x.test")).toBeUndefined()
  expect(normalizeEmail("x@people.invalid")).toBeUndefined()
  expect(normalizeEmail(42)).toBeUndefined()
  expect(browserName("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36 Edg/130")).toBe("Edge on Windows")
  expect(browserName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit Version/18 Safari/604")).toBe("Safari on iOS")
  expect(browserName(undefined)).toBe("Browser")
})

test("static paths: a file inside, never outside; hidden, NUL, backslash, encoded dots and links out refused", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "zorel-static-")))
  const root = join(dir, "web")
  mkdirSync(join(root, "assets"), { recursive: true })
  writeFileSync(join(root, "index.html"), "i")
  writeFileSync(join(root, "assets", "a-12345678.js"), "j")
  writeFileSync(join(root, ".env"), "s")
  writeFileSync(join(dir, "secret"), "x")
  symlinkSync(join(dir, "secret"), join(root, "out"))
  expect(resolveStatic(root, "/")).toBe(join(root, "index.html"))
  expect(resolveStatic(root, "/assets/a-12345678.js")).toBe(join(root, "assets", "a-12345678.js"))
  for (const bad of ["/../secret", "/assets/../../secret", "/%2e%2e/secret", "/assets/%2e%2e%2f%2e%2e%2fsecret", "/.env", "/%2eenv", "/out", "/a\0b", "/a%00b", "/assets\\..\\secret", "/%E0%A4%A", "/missing.js", "/assets"])
    expect(resolveStatic(root, bad), bad).toBeUndefined()
  expect(cacheOf("/assets/index-DfK3a1bC.js")).toBe("public, max-age=31536000, immutable")
  expect(cacheOf("/assets/style.css")).toBe("no-cache")
  expect(cacheOf("/index.html")).toBe("no-cache")
})

test("settings: the web build and the origin list are checked at start; absent they change nothing", () => {
  const env = { ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: "https://zorel.example" }
  const dir = mkdtempSync(join(tmpdir(), "zorel-web-env-"))
  expect(serverModeFrom(env)).not.toHaveProperty("webDir") // as before
  expect(serverModeFrom(env)).not.toHaveProperty("allowedOrigins")
  expect(() => serverModeFrom({ ...env, ZOREL_WEB_DIR: dir })).toThrow("index.html") // set but no build in it
  expect(() => serverModeFrom({ ...env, ZOREL_WEB_DIR: join(dir, "nope") })).toThrow("ZOREL_WEB_DIR")
  writeFileSync(join(dir, "index.html"), "x")
  expect(serverModeFrom({ ...env, ZOREL_WEB_DIR: dir })!.webDir).toBe(realpathSync(dir))
  const at = (v: string) => serverModeFrom({ ...env, ZOREL_ALLOWED_ORIGINS: v })!.allowedOrigins
  expect(at("https://a.example, http://localhost:5173/, https://zorel.example, https://a.example")).toEqual(["https://a.example", "http://localhost:5173"]) // exact, deduped, its own left out
  for (const bad of ["*", "https://*.example", "http://lan.example", "nope", "null"]) expect(() => at(bad), bad).toThrow("ZOREL_ALLOWED_ORIGINS")
})

test("security headers: only this server's origin, no framing", () => {
  const h = securityHeaders(serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: "https://zorel.example" })!)
  expect(h["content-security-policy"]).toContain("connect-src 'self' https://zorel.example wss://zorel.example")
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'")
  expect(h["content-security-policy"]).toContain("script-src 'self' 'wasm-unsafe-eval';")
  expect(h["content-security-policy"]).not.toMatch(/\*|'unsafe-eval'|script-src[^;]*unsafe-inline/)
  expect(h["x-content-type-options"]).toBe("nosniff")
  expect(h["referrer-policy"]).toBe("same-origin")
})

// The access matrix for the routes of spec 037: the sign-in pages are open (the guard still checks Origin on a post),
// everything under /api/web needs a session and is for any member, and a device row is reached by its owner or an admin.
test("access matrix: web pages open, /api/web for any signed-in person, devices by owner or admin", () => {
  for (const [method, path] of [["GET", "/login"], ["POST", "/login"], ["GET", "/join"], ["POST", "/join"], ["GET", "/reset"], ["POST", "/reset"], ["GET", "/chat/1"]] as const)
    expect(openPath(path), `${method} ${path}`).toBe(true)
  const member = { role: "member", sessionAt: Date.now() }
  for (const [method, path] of [["GET", "/api/web/session"], ["POST", "/api/web/logout"], ["POST", "/api/web/password"], ["POST", "/api/web/email"], ["POST", "/api/web/pair"], ["PATCH", "/api/devices/x1"], ["DELETE", "/api/devices/x1"], ["GET", "/api/devices"]] as const) {
    expect(openPath(path), `${method} ${path}`).toBe(false) // needs a session…
    expect(adminCheck(method, path, member), `${method} ${path}`).toBeUndefined() // …and a member may use it (the handler keeps it to their own)
  }
})

test("static text goes out gzipped to a browser that takes it, once compressed per file; images and tiny files go as they are", () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-gzip-"))
  const file = join(dir, "app.js")
  const text = new TextEncoder().encode("export const x = 1\n".repeat(500))
  writeFileSync(file, text)
  const small = gzipFor(file, "text/javascript;charset=utf-8", text, "gzip, deflate, br")!
  expect(small.length).toBeLessThan(text.length / 4)
  expect(new TextDecoder().decode(Bun.gunzipSync(small))).toBe(new TextDecoder().decode(text))
  expect(gzipFor(file, "text/javascript", text, "gzip")).toBe(small) // the same bytes again, not compressed twice
  expect(gzipFor(file, "text/javascript", text, undefined)).toBeUndefined()
  expect(gzipFor(file, "text/javascript", text, "br")).toBeUndefined()
  expect(gzipFor(file, "image/png", text, "gzip")).toBeUndefined()
  expect(gzipFor(file, "text/javascript", text.slice(0, 100), "gzip")).toBeUndefined()
})
