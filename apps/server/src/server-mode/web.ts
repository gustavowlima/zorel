// Web access on a team server (spec 037): the React app's static build, and a browser's way in that reuses what the
// server already has. Only when ZOREL_WEB_DIR is set; without it none of this exists and the server answers browsers
// as before. A browser signs in on the app's own pages (served from the build; the engine answers their POSTs in JSON) with an e-mail and a password (Better Auth's emailAndPassword,
// its routes unmounted: these are ours, behind the guard), an account made only from an invitation, and gets a
// first-party session cookie: HttpOnly (the page's scripts never see it), SameSite=Strict, `__Host-` and Secure on
// https. The cookie is a Better Auth session like a device's, with no device behind it; auth.ts `personOf` turns it
// into the bearer the rest already understands, so roles, visibility and revocation are unchanged. Spec 037.
import { createHash } from "node:crypto"
import { realpathSync, statSync } from "node:fs"
import { extname, join, sep } from "node:path"
import { ByteSize, Effect, Layer } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { addPerson, auditRaw, browserName, checkPassword, dropSessions, endBrowser, emailTaken, hasPlaceholderEmail, normalizeEmail, personOf, roleOf, setCredential, startSession, WEB_ABSOLUTE_MS, WEB_AGENT, WEB_IDLE_MS, type ZorelAuth } from "./auth"
import { MAX_PASSWORD, passwordProblem, throttle } from "./passwords"
import { claimLimit, peerOf, type ServerIdentity } from "#server/devices/devices"
import { ENDED, type LiveSessions } from "./live-sessions"
import { clip, codeFailure, issueCode, pairingOffer, peekCode, useCode } from "#server/devices/pairing"
import type { ServerMode } from "./server-mode"
import { PAGE_POLICY, PAGE_SANDBOX } from "@zorel/contracts/page"
import { PROFILE_PHOTO_MAX_BYTES, type WebProfile } from "@zorel/contracts/routes"
import { profilePhoto, profileUsage } from "./web-profile"
import { pushKey, subscriptionOf } from "#server/devices/web-push"

export const CSRF_HEADER = "x-zorel-csrf" // the page sets it on every call that changes something; a form on another site can't

// ---- static files -----------------------------------------------------------------------------------------------


// A bundler's hashed file (assets/index-DfK3a1bC.js): its name changes with its content, so it's kept for a year.
const HASHED = /^\/assets\/.+-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/
export const cacheOf = (urlPath: string) => (HASHED.test(urlPath) ? "public, max-age=31536000, immutable" : "no-cache")

// Text files go out gzipped to a browser that takes it (the biggest screen's script is 1.4 MB, 430 KB gzipped: over a slow
// link it is most of a page change). Each file is compressed once, kept by its path, size and time, and sent again as is.
const COMPRESSIBLE = /^(text\/|application\/(javascript|json|manifest\+json)|image\/svg\+xml)/
const gzipped = new Map<string, Uint8Array<ArrayBuffer>>()
export function gzipFor(target: string, type: string, bytes: Uint8Array<ArrayBuffer>, acceptEncoding: string | undefined): Uint8Array<ArrayBuffer> | undefined {
  if (!COMPRESSIBLE.test(type) || bytes.length < 1024 || !/\bgzip\b/.test(acceptEncoding ?? "")) return undefined
  const stat = statSync(target)
  const key = `${target}:${stat.size}:${stat.mtimeMs}`
  let out = gzipped.get(key)
  if (!out) {
    out = Bun.gzipSync(bytes)
    gzipped.set(key, out)
  }
  return out.length < bytes.length ? out : undefined
}

// The file a URL path names inside `root` (a real path), or undefined. One decode only; no NUL, backslash or hidden
// (dot) segment, so `..`, `.env` and `.git` never resolve; the real path of the result must still be inside the root
// (a link pointing out is refused) and a file.
export function resolveStatic(root: string, urlPath: string): string | undefined {
  let rel: string
  try {
    rel = decodeURIComponent(urlPath)
  } catch {
    return undefined
  }
  if (rel.includes("\0") || rel.includes("\\") || (process.platform === "win32" && rel.includes(":"))) return undefined
  const parts = rel.split("/").filter(Boolean)
  if (parts.some((p) => p.startsWith("."))) return undefined
  try {
    const real = realpathSync(join(root, ...(parts.length ? parts : ["index.html"])))
    return real.startsWith(root + sep) && statSync(real).isFile() ? real : undefined
  } catch {
    return undefined
  }
}

// What a browser gets with every page of ours: scripts and connections only from this server, nothing frames it, no
// referrer leaves. `connect-src` names the server's own origin and its WebSocket twin (Safari doesn't count 'self' for
// ws:). Styles may be inline (React's style attributes); scripts never.
export function securityHeaders(mode: ServerMode): Record<string, string> {
  const origin = mode.publicUrl.origin
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'", // the code editor's colours are WebAssembly; JavaScript's own eval stays refused
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${origin} ${origin.replace(/^http/, "ws")}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join("; ")
  return {
    "content-security-policy": csp,
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin", // not no-referrer: with it a browser sends `Origin: null` on a form POST, and the Origin check refuses sign-in
    "x-frame-options": "DENY",
    "cross-origin-opener-policy": "same-origin"
  }
}

// The one file that does run inline scripts: the empty frame a page an agent wrote runs in (apps/web page-frame.tsx). `sandbox`
// takes its origin away, so it reaches nothing of ours even if opened by itself, and nothing in it touches the network.
export const PAGE_FRAME = "/page-frame.html"
export const pageFrameHeaders: Readonly<Record<string, string>> = {
  "content-security-policy": `sandbox ${PAGE_SANDBOX}; ${PAGE_POLICY}; frame-ancestors 'self'`,
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer"
}

// What a failed sign-in, sign-up or reset answers: the app (apps/web) owns the words for each code.
export type MessageKey = "bad_login" | "locked" | "code_invalid" | "code_used" | "code_expired" | "wrong_address" | "bad_email" | "email_unusable" | "name_needed" | "too_short" | "too_long" | "too_common" | "too_simple" | "has_email"

const MAX_FORM = 4096
const hashOf = (text: string) => createHash("sha256").update(text).digest("base64url").slice(0, 12)

// ---- routes -------------------------------------------------------------------------------------------------------

export function webRoutes(mode: ServerMode, a: ZorelAuth, live: LiveSessions, identity: ServerIdentity) {
  const root = mode.webDir!
  const cookie = a.cookie!
  const secure = mode.publicUrl.protocol === "https:"
  const headers = securityHeaders(mode)
  const attrs = `Path=/; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`
  const requests = claimLimit(30) // requests to the sign-in pages a minute from one address…
  const overall = claimLimit(300) // …and all of them together
  const byEmail = throttle(5) // failed sign-ins: 5 free per e-mail as typed (real or not), then a growing lock; a success releases it
  const byPeer = throttle(20)
  const byPerson = throttle(5) // wrong "current password" on a signed-in person's own changes
  const json = (body: unknown, status = 200, extra: Record<string, string> = {}) => HttpServerResponse.jsonUnsafe(body, { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra } })
  const refuse = (error: MessageKey, status = 400) => json({ error }, status)
  // Never a stack trace to the browser: the cause goes to the log, the person gets a plain 500.
  const safe = <E, R>(what: string, e: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>) =>
    e.pipe(Effect.catchCause((cause) => Effect.logError(`web ${what} failed`, cause).pipe(Effect.as(json({ error: "server_error" }, 500)))))
  const audit = (action: string, actorId: string, name: string, outcome: "success" | "failure" | "denied" = "success") => auditRaw(a.db, { action, actorId, target: { type: "account", id: actorId, name }, outcome })

  // The fields of a sign-in body, size-limited: JSON (the app) or urlencoded; empty when the body is too big or not readable.
  const formOf = (req: HttpServerRequest.HttpServerRequest) =>
    Effect.gen(function* () {
      const text = Number(req.headers["content-length"] ?? 0) > MAX_FORM ? "" : yield* Effect.orElseSucceed(req.text, () => "")
      const body = text.length > MAX_FORM ? "" : text
      let values: Record<string, unknown> = {}
      if ((req.headers["content-type"] ?? "").includes("application/json")) {
        try {
          const parsed: unknown = JSON.parse(body)
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) values = parsed as Record<string, unknown>
        } catch {} // not JSON: every field reads as empty, and the handler answers its usual refusal
      } else values = Object.fromEntries(new URLSearchParams(body))
      return (name: string, max: number) => (typeof values[name] === "string" ? (values[name] as string) : "").slice(0, max)
    })
  const tooMany = (req: HttpServerRequest.HttpServerRequest) => !requests(peerOf(mode, req)) || !overall("*")
  // A session and its cookie; the app moves on by itself.
  // Every connection is a device (spec 037): the browser gets a device row under the person (no key; its session is it),
  // named from its User-Agent, and the session names the device.
  const signedIn = (personId: string, req: HttpServerRequest.HttpServerRequest) =>
    Effect.gen(function* () {
      const deviceId = crypto.randomUUID()
      const name = browserName(req.headers["user-agent"])
      const now = Date.now()
      a.db.query("INSERT INTO devices (id, person_id, name, kind, public_key, state, created_at, used_at) VALUES (?, ?, ?, 'browser', '', 'active', ?, ?)").run(deviceId, personId, name, now, now)
      auditRaw(a.db, { action: "device.created", actorId: personId, target: { type: "device", id: deviceId, name } })
      const session = yield* startSession(a, personId, { expiresAt: new Date(now + WEB_IDLE_MS), userAgent: `${WEB_AGENT}${deviceId}` })
      const person = a.db.query("SELECT name FROM auth_users WHERE id = ?").get(personId) as { name: string } | null
      // The name, for the sign-in page to greet this browser next time.
      return json({ ok: true, name: person?.name }, 200, { "set-cookie": `${cookie}=${session.token}; ${attrs}; Max-Age=${WEB_ABSOLUTE_MS / 1000}` })
    })
  const endSessions = (personId: string, except?: string) => {
    for (const id of dropSessions(a, personId, except)) live.end({ sessionId: id }, ENDED.expired)
  }

  // A server with no owner yet has nobody to sign in: GET /login sends to the sign-up, where the first owner's code goes.
  const noOwner = () => (a.db.query("SELECT COUNT(*) AS n FROM auth_members WHERE role LIKE '%owner%'").get() as { n: number }).n === 0
  // E-mail and password. A wrong password and an unknown e-mail answer and take the same; failures and locks are
  // audited (the e-mail only as a short hash); a lock is keyed on what was typed, so it says nothing about who exists.
  const Login = HttpRouter.add("POST", "/login", (req) =>
    safe(
      "login",
      Effect.gen(function* () {
        if (tooMany(req)) return refuse("locked", 429)
        const field = yield* formOf(req)
        const typed = field("email", 254).trim().toLowerCase()
        const email = normalizeEmail(typed)
        const password = field("password", MAX_PASSWORD + 1)
        const ek = `e:${typed}`
        const pk = `p:${peerOf(mode, req)}`
        if (byEmail.locked(ek) || byPeer.locked(pk)) return refuse("locked", 429)
        const id = password.length > MAX_PASSWORD ? undefined : yield* checkPassword(a, email ?? "nobody@example.invalid", password)
        if (!id || !email || !roleOf(a, id)) {
          const l1 = byEmail.fail(ek)
          const l2 = byPeer.fail(pk)
          audit("web.sign_in_failed", "anonymous", hashOf(typed), "failure")
          if (l1.justLocked || l2.justLocked) audit("web.locked", "anonymous", hashOf(typed), "denied")
          return l1.locked || l2.locked ? refuse("locked", 429) : refuse("bad_login", 401)
        }
        byEmail.release(ek) // a typo before this doesn't count against the real person
        return yield* signedIn(id, req)
      })
    )
  )

  // No open registration: only a role invitation (and the first owner's, from `zorel-server pair`) makes an account,
  // with the e-mail it is bound to when it was made for one address.
  const Join = HttpRouter.add("POST", "/join", (req) =>
    safe(
      "join",
      Effect.gen(function* () {
        if (tooMany(req)) return refuse("locked", 429)
        const field = yield* formOf(req)
        const code = clip(field("code", 32), 32)
        const name = clip(field("person", 80), 80)
        const email = normalizeEmail(field("email", 254))
        const password = field("password", MAX_PASSWORD + 1)
        const pk = `p:${peerOf(mode, req)}`
        if (byPeer.locked(pk)) return refuse("locked", 429)
        const peeked = code ? peekCode(a.db, code) : undefined
        if (!code || !peeked?.role) {
          byPeer.fail(pk)
          return refuse(code ? codeFailure(a.db, code) : "code_invalid", 401)
        }
        if (!name) return refuse("name_needed")
        if (!email) return refuse("bad_email")
        if (peeked.email && peeked.email !== email) return refuse("wrong_address") // not spent
        const weak = passwordProblem(password, email)
        if (weak) return refuse(weak)
        if (yield* emailTaken(a, email)) return refuse("email_unusable")
        // The code is spent: the rest runs to its end even if the page is gone.
        return yield* Effect.uninterruptible(
          Effect.gen(function* () {
            const used = useCode(a.db, code)
            if (!used?.role) return refuse("code_invalid", 401)
            const personId = yield* addPerson(a, name, used.role, { email, password })
            auditRaw(a.db, { action: "team.joined", actorId: personId, target: { type: "person", id: personId, name: `${name} (${used.role})` } })
            return yield* signedIn(personId, req)
          })
        )
      })
    )
  )

  // Reset: a code an owner or admin made for this person (the existing member code, audited when made). It sets the
  // password, and the e-mail too for someone who only has a device's placeholder. Every session of the person ends.
  const Reset = HttpRouter.add("POST", "/reset", (req) =>
    safe(
      "reset",
      Effect.gen(function* () {
        if (tooMany(req)) return refuse("locked", 429)
        const field = yield* formOf(req)
        const typedEmail = field("email", 254)
        const code = clip(field("code", 32), 32)
        const password = field("password", MAX_PASSWORD + 1)
        const pk = `p:${peerOf(mode, req)}`
        if (byPeer.locked(pk)) return refuse("locked", 429)
        const peeked = code ? peekCode(a.db, code) : undefined
        const personId = peeked?.personId
        if (!code || !personId || !roleOf(a, personId)) {
          byPeer.fail(pk)
          return refuse("code_invalid", 401)
        }
        const placeholder = hasPlaceholderEmail(a, personId)
        const email = placeholder ? normalizeEmail(typedEmail) : undefined
        if (placeholder && !email) return refuse("bad_email")
        const current = (a.db.query("SELECT email FROM auth_users WHERE id = ?").get(personId) as { email: string }).email
        const weak = passwordProblem(password, email ?? current)
        if (weak) return refuse(weak)
        if (email && (yield* emailTaken(a, email))) return refuse("email_unusable")
        // The code is spent: the rest runs to its end even if the page is gone.
        return yield* Effect.uninterruptible(
          Effect.gen(function* () {
            if (!useCode(a.db, code)) return refuse("code_invalid", 401)
            yield* setCredential(a, personId, password, email)
            endSessions(personId)
            live.end({ personId }, ENDED.expired)
            audit("web.password_reset", personId, "reset code")
            return json({ ok: true, email: email ?? current }) // who holds the code signs in with it next
          })
        )
      })
    )
  )

  const me = (req: HttpServerRequest.HttpServerRequest) => personOf(a, req.headers)

  // Who the cookie is (the app asks it on load; a 401 means show /login). Signed in by the guard already.
  const Whoami = HttpRouter.add("GET", "/api/web/session", (req) =>
    safe(
      "session",
      Effect.gen(function* () {
        const p = yield* me(req)
        if (!p) return json({ error: "signed_out" }, 401)
        return json({ id: p.id, name: p.name, role: p.role, expiresAt: p.session?.expiresAt ?? null, via: p.deviceId ? "device" : "web" })
      })
    )
  )

  const Profile = HttpRouter.add("GET", "/api/web/profile", (req) =>
    safe("profile", Effect.gen(function* () {
      const p = yield* me(req)
      if (!p?.session) return json({ error: "signed_out" }, 401)
      const row = a.db.query("SELECT image FROM auth_users WHERE id = ?").get(p.id) as { image: string | null } | null
      const profile: WebProfile = { name: p.name, role: p.role, photo: profilePhoto(row?.image) ?? null, usage: profileUsage(a.db, p.id) }
      return json(profile)
    }))
  )
  const Photo = HttpRouter.add("PUT", "/api/web/profile/photo", (req) =>
    safe("profile photo", Effect.gen(function* () {
      const p = yield* me(req)
      if (!p?.session) return json({ error: "signed_out" }, 401)
      const limit = ByteSize.bytes(Math.ceil(PROFILE_PHOTO_MAX_BYTES * 4 / 3) + 128)
      const body = yield* req.json.pipe(
        Effect.provideService(HttpServerRequest.MaxBodySize, limit),
        Effect.orElseSucceed(() => null)
      )
      const photo = body && typeof body === "object" && "photo" in body ? profilePhoto(body.photo) : undefined
      if (photo === undefined) return json({ error: "invalid_photo" }, 400)
      a.db.query("UPDATE auth_users SET image = ?, updatedAt = ? WHERE id = ?").run(photo, Date.now(), p.id)
      return json({ photo })
    }))
  )

  // Notices to this browser (web-push.ts): the key it subscribes with, and the subscription kept on its device's row, so
  // signing out or revoking the device ends them too. A subscription belongs to the browser: the sign-in before this one
  // may have left it on an older device.
  const PushKey = HttpRouter.add("GET", "/api/web/push", () => Effect.succeed(json({ key: pushKey(identity) })))
  const PushSave = HttpRouter.add("PUT", "/api/web/push", (req) =>
    safe("push", Effect.gen(function* () {
      const p = yield* me(req)
      if (!p?.browserId) return json({ error: "not_a_web_session" }, 400)
      const body = (yield* Effect.orElseSucceed(req.json, () => null)) as { subscription?: unknown } | null
      const subscription = body?.subscription === null ? null : subscriptionOf(body?.subscription) // null: no more notices here
      if (subscription === undefined) return json({ error: "bad_subscription" }, 400)
      const token = subscription && JSON.stringify(subscription)
      a.db.transaction(() => {
        if (token) a.db.query("UPDATE devices SET push_token = NULL WHERE push_token = ?").run(token)
        a.db.query("UPDATE devices SET push_token = ? WHERE id = ?").run(token, p.browserId!)
      })()
      return json({ ok: true })
    }))
  )

  // Sign out: this browser's session, or every browser of the person (`all`). The sockets they opened close at once.
  const Logout = HttpRouter.add("POST", "/api/web/logout", (req) =>
    safe(
      "logout",
      Effect.gen(function* () {
        const p = yield* me(req)
        if (!p?.session) return json({ error: "signed_out" }, 401)
        const body = (yield* Effect.orElseSucceed(req.json, () => ({}))) as { all?: unknown }
        // This browser's device, or all of the person's browser devices; each one's session goes with it.
        const mine = (
          body.all === true
            ? a.db.query("SELECT id FROM devices WHERE person_id = ? AND kind = 'browser' AND state = 'active'").all(p.id)
            : a.db.query("SELECT id FROM devices WHERE id = ? AND person_id = ? AND kind = 'browser' AND state = 'active'").all(p.browserId ?? "", p.id)
        ) as Array<{ id: string }>
        if (!mine.length) return json({ error: "not_a_web_session" }, 400) // a key-bound device ends by revoking it
        for (const d of mine) {
          a.db.query("DELETE FROM auth_sessions WHERE userAgent = ?").run(`${WEB_AGENT}${d.id}`)
          endBrowser(a, d.id, p.id, "signed out")
          live.end({ deviceId: d.id }, ENDED.expired)
        }
        audit("web.signed_out", p.id, body.all === true ? "all browsers" : "this browser")
        return json({ ok: true }, 200, { "set-cookie": `${cookie}=; ${attrs}; Max-Age=0` })
      })
    )
  )

  // A code for another device (a phone, another computer) asked from a browser: this browser holds no device key to sign
  // with (devices.ts Pair), so the person proves themselves with their password again, limited like the changes below.
  // `verify`: only checks the password (the page asks before it shows the QR); the code itself is made with the name.
  const Pair = HttpRouter.add("POST", "/api/web/pair", (req) =>
    safe(
      "pair",
      Effect.gen(function* () {
        const p = yield* me(req)
        if (!p?.session) return json({ error: "signed_out" }, 401)
        const body = (yield* Effect.orElseSucceed(req.json, () => ({}))) as Record<string, unknown>
        const password = typeof body.password === "string" && body.password.length <= MAX_PASSWORD ? body.password : ""
        const row = a.db.query("SELECT email FROM auth_users WHERE id = ?").get(p.id) as { email: string }
        if (byPerson.locked(p.id)) return json({ error: "locked" }, 429)
        if (hasPlaceholderEmail(a, p.id)) return json({ error: "no_password" }, 400)
        if ((yield* checkPassword(a, row.email, password)) !== p.id) {
          const l = byPerson.fail(p.id)
          audit("web.pair_refused", p.id, "wrong password", "failure")
          if (l.justLocked) audit("web.locked", p.id, "pairing a device", "denied")
          return json({ error: "wrong_password" }, l.locked ? 429 : 403)
        }
        byPerson.release(p.id)
        if (body.verify === true) return json({ ok: true })
        const made = issueCode(a.db, { personId: p.id }, undefined, clip(body.name, 60))
        audit("web.pair_code_made", p.id, "from a browser, with the password")
        return json(pairingOffer(made, { url: mode.publicUrl.origin, fp: identity.fingerprint }))
      })
    )
  )

  // Own password and e-mail changes (Better Auth's own routes are off): the current password every time, limited, and
  // every other session of the person ends.
  const change = (what: "password" | "email") =>
    HttpRouter.add("POST", `/api/web/${what}`, (req) =>
      safe(
        what,
        Effect.gen(function* () {
          const p = yield* me(req)
          if (!p?.session) return json({ error: "signed_out" }, 401)
          const body = (yield* Effect.orElseSucceed(req.json, () => ({}))) as Record<string, unknown>
          const current = typeof body.current === "string" && body.current.length <= MAX_PASSWORD ? body.current : ""
          const row = a.db.query("SELECT email FROM auth_users WHERE id = ?").get(p.id) as { email: string }
          if (byPerson.locked(p.id)) return json({ error: "locked" }, 429)
          if (hasPlaceholderEmail(a, p.id)) return json({ error: "no_password" }, 400) // no credential yet: ask an admin for a reset code
          if ((yield* checkPassword(a, row.email, current)) !== p.id) {
            const l = byPerson.fail(p.id)
            audit(`web.${what}_refused`, p.id, "wrong current password", "failure")
            if (l.justLocked) audit("web.locked", p.id, "own changes", "denied")
            return json({ error: "wrong_password" }, l.locked ? 429 : 403)
          }
          byPerson.release(p.id)
          const keep = p.session.id
          // Both or neither, even if the page is gone: the other sessions end with the old password.
          const changed = (password: string, email?: string) =>
            Effect.uninterruptible(
              Effect.andThen(setCredential(a, p.id, password, email), Effect.sync(() => {
                endSessions(p.id, keep)
                audit(`web.${what}_changed`, p.id, "own account")
              }))
            )
          if (what === "password") {
            const weak = passwordProblem(body.next, row.email)
            if (weak) return json({ error: weak }, 400)
            yield* changed(body.next as string)
          } else {
            const email = normalizeEmail(body.email)
            if (!email) return json({ error: "bad_email" }, 400)
            if (email !== row.email && (yield* emailTaken(a, email))) return json({ error: "email_unusable" }, 400)
            yield* changed(current, email)
          }
          return json({ ok: true })
        })
      )
    )

  // Everything else a browser asks for (not the API): a file of the build, else the app's index.html so a route of the
  // app opens on reload (/login, /join and /reset are routes of the app). A missing file with an extension is a 404,
  // never the page. Open: it's the app's shell, no data.
  const serveApp = (req: HttpServerRequest.HttpServerRequest) =>
    safe(
      "static",
      Effect.gen(function* () {
        const path = new URL(req.url, "http://x").pathname
        if (path.startsWith("/api/") || path === "/rpc") return json({ error: "not_found" }, 404)
        const file = resolveStatic(root, path)
        const target = file ?? (extname(path) === "" ? resolveStatic(root, "/index.html") : undefined)
        if (!target) return json({ error: "not_found" }, 404)
        const index = !file || file.endsWith(`${sep}index.html`)
        const asset = Bun.file(target)
        const bytes = new Uint8Array(yield* Effect.promise(() => asset.arrayBuffer()))
        const small = gzipFor(target, asset.type, bytes, req.headers["accept-encoding"])
        return HttpServerResponse.uint8Array(small ?? bytes, { contentType: asset.type, headers: { ...(path === PAGE_FRAME ? pageFrameHeaders : headers), vary: "accept-encoding", ...(small && { "content-encoding": "gzip" }), "cache-control": index ? "no-cache" : cacheOf(path) } })
      })
    )
  // Whether this server still waits for its first owner: the sign-up page hides its "sign in" link then, as /login would
  // only bounce back. It says nothing the /login redirect does not already show.
  const FirstRun = HttpRouter.add("GET", "/auth/state", () => Effect.succeed(json({ firstRun: noOwner() })))
  const App = HttpRouter.add("GET", "/*", serveApp)
  // The first-run rule: a server with no owner sends /login to the sign-up; otherwise the app answers it.
  const LoginPage = HttpRouter.add("GET", "/login", (req) =>
    noOwner() ? Effect.succeed(HttpServerResponse.empty({ status: 303, headers: { location: "/join", "cache-control": "no-store" } })) : serveApp(req)
  )

  return Layer.mergeAll(FirstRun, LoginPage, Login, Join, Reset, Whoami, Profile, Photo, PushKey, PushSave, Logout, Pair, change("password"), change("email"), App)
}
