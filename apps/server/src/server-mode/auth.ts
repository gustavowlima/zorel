// Identity in server mode (spec 014, research R1–R4): Better Auth on the same SQLite file through its own connection,
// its tables prefixed auth_, telemetry off. It keeps the people, their sessions and the team (one organization, roles
// owner / admin / member). Nobody has a password, an e-mail or a passkey: a person is their devices (devices.ts),
// each holding its own key, and every session is one a device signed for (an hour long). People join by an invite
// code typed in the app (pairing.ts). Zorel owns who a request is (Actor) and everything about resources.
import { Database } from "bun:sqlite"
import { betterAuth } from "better-auth"
import { getMigrations } from "better-auth/db/migration"
import { bearer, organization } from "better-auth/plugins"
import { Effect } from "effect"
import { reasonOf } from "#server/lib/command"
import { MAX_PASSWORD, MIN_PASSWORD } from "./passwords"
import type { ServerMode } from "./server-mode"

export type Role = "owner" | "admin" | "member"
export interface Person {
  readonly id: string
  readonly role: Role
}
export interface SignedIn extends Person {
  readonly name: string
  readonly browserId?: string | undefined // the browser device whose session this is (spec 037): a device row with no key
  readonly deviceId?: string | undefined // the device whose signature made this session (devices.ts names it "device:<id>")
  readonly session?: { readonly id: string; readonly expiresAt: number } | undefined // which one, and until when
}

// Audit rows written straight to Zorel's table (sign-ins and the team happen outside Zorel's Effect services).
export function auditRaw(db: Database, e: { action: string; actorId: string; target: { type: string; id: string; name: string }; outcome?: "success" | "failure" | "denied"; reason?: string }) {
  db.query("INSERT INTO audit_events (id, at, action, actor_type, actor_id, target_type, target_id, target_name, outcome, reason, changes) VALUES (?, ?, ?, 'user', ?, ?, ?, ?, ?, ?, '[]')").run(
    crypto.randomUUID(),
    Date.now(),
    e.action,
    e.actorId,
    e.target.type,
    e.target.id,
    e.target.name,
    e.outcome ?? "success",
    e.reason ?? null
  )
}

export const AUTH_SECRET = "auth-secret"

export const SESSION_MS = 60 * 60 * 1000 // a device's session: an hour, then it signs for a new one
// A browser's session (spec 037 D6): idle 12 h (a use pushes it), 7 days at most from sign-in.
export const WEB_IDLE_MS = 12 * 60 * 60 * 1000
export const WEB_ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000
export const WEB_AGENT = "web:" // userAgent of a browser's session in auth_sessions (devices' is "device:")
// Where a mail goes when an operator configures a sender (spec 037 D9). Nothing here sends mail: without one, e-mail is
// never required and an owner or admin makes the reset code.
export interface Mailer {
  send(to: string, subject: string, text: string): Promise<void>
}

export function makeAuth(o: { dbPath: string; secret: string; mode: ServerMode; mailer?: Mailer }) {
  const db = new Database(o.dbPath)
  db.exec("PRAGMA journal_mode = WAL")
  db.exec("PRAGMA busy_timeout = 5000") // Zorel's own connection writes the same file
  const origin = o.mode.publicUrl.origin
  const auth = betterAuth({
    database: db,
    baseURL: origin,
    basePath: "/api/auth",
    secret: o.secret,
    trustedOrigins: [origin, ...(o.mode.allowedOrigins ?? [])],
    // Closed doors (spec 037 D2): Better Auth's HTTP routes aren't mounted at all; these would be a password-guessing
    // oracle for a stolen session with no limit, so they stay off even if someone mounts the handler. Password and
    // e-mail changes go through web.ts, which needs the current password and is limited.
    disabledPaths: ["/verify-password", "/change-password", "/change-email", "/sign-up/email"],
    emailAndPassword: {
      enabled: true,
      disableSignUp: true, // an account is made only from an invitation (addPerson)
      autoSignIn: false,
      minPasswordLength: MIN_PASSWORD,
      maxPasswordLength: MAX_PASSWORD,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 60 * 60,
      requireEmailVerification: o.mailer !== undefined
    },
    ...(o.mailer && { emailVerification: { sendVerificationEmail: async ({ user, url }: { user: { email: string }; url: string }) => o.mailer!.send(user.email, "Verify your e-mail", `Open this link to verify your address: ${url}`) } }),
    telemetry: { enabled: false },
    user: { modelName: "auth_users" },
    // A device's session lasts its hour and no more (devices.ts signs for a new one): Better Auth's defaults (7 days,
    // extended on use) would keep a stolen token alive for a week.
    // cookieCache off: every request reads its session from the database, so a sign-out, a new password or a removal
    // stops it everywhere at once.
    session: { modelName: "auth_sessions", expiresIn: SESSION_MS / 1000, disableSessionRefresh: true, cookieCache: { enabled: false } },
    account: { modelName: "auth_accounts" },
    verification: { modelName: "auth_verifications" },
    // Sessions are made by devices.ts (a device's signature): the activity log has each one (FR-012).
    databaseHooks: {
      session: {
        create: {
          after: async (s) => {
            try {
              auditRaw(db, { action: "auth.signed_in", actorId: s.userId, target: { type: "session", id: s.id, name: s.userAgent ?? "" } })
            } catch (e) {
              console.warn("audit write failed", e) // the log must not stop a sign-in
            }
          }
        }
      }
    },
    advanced: { ipAddress: { ipAddressHeaders: ["x-forwarded-for"], trustedProxies: [...o.mode.trustedProxies] } },
    plugins: [
      organization({
        allowUserToCreateOrganization: false, // one team per server, made with its first owner
        schema: { organization: { modelName: "auth_organizations" }, member: { modelName: "auth_members" }, invitation: { modelName: "auth_invitations" } }
      }),
      bearer() // a device's session comes as a bearer token
      // Later (spec 037 D11): twoFactor() and passkey() join here, with a second step in web.ts's sign-in. Not enabled.
    ]
  })
  // Web access (spec 037): the browser's session cookie, only when the server serves the web app (ZOREL_WEB_DIR).
  return { auth, db, cookie: o.mode.webDir === undefined ? undefined : sessionCookieName(o.mode) }
}
// `__Host-` (https): the browser keeps it to this exact host, Secure, Path=/, no Domain, so no sibling subdomain can set it.
export const sessionCookieName = (mode: ServerMode) => (mode.publicUrl.protocol === "https:" ? "__Host-zorel_session" : "zorel_session")
export type ZorelAuth = ReturnType<typeof makeAuth>

// Its own tables, created or updated at start (after Zorel's migrations; Zorel never writes them).
export const migrateAuth = (a: ZorelAuth) => Effect.promise(async () => (await getMigrations(a.auth.options)).runMigrations())

// Better Auth's own writes and reads, past its HTTP routes.
const inside = (a: ZorelAuth) => Effect.promise(() => a.auth.$context)

// Who a request is: its session (cookie, or a device's bearer) and their role in the team; none when signed out or no
// longer a member (removed people keep no access even if a session survived). Whether it's a device comes from the
// session itself, however the token arrived, not from which header carried it.
const DEVICE_SESSION = /^device:(.+)$/
// The browser's session cookie, when this server serves the web app (spec 037): its token, else undefined.
export function sessionCookie(a: ZorelAuth, headers: Readonly<Record<string, string | undefined>>): string | undefined {
  if (!a.cookie) return undefined
  for (const part of (headers.cookie ?? "").split(";")) {
    const at = part.indexOf("=")
    if (at > 0 && part.slice(0, at).trim() === a.cookie) return part.slice(at + 1).trim() || undefined
  }
  return undefined
}
export const personOf = Effect.fn("auth.personOf")(function* (a: ZorelAuth, source: Readonly<Record<string, string | undefined>>): Effect.fn.Return<SignedIn | undefined> {
  // Only what proves who it is: a bearer, or this server's own cookie turned into one. Ambient cookies never reach Better Auth.
  const headers = new Headers(source as Record<string, string>)
  const token = headers.get("authorization") ? undefined : sessionCookie(a, source)
  headers.delete("cookie")
  if (token) headers.set("authorization", `Bearer ${token}`)
  const session = yield* Effect.tryPromise(() => a.auth.api.getSession({ headers })).pipe(Effect.catch((e) => Effect.as(Effect.logWarning("a session couldn't be read: the request counts as signed out", reasonOf(e.cause)), null)))
  if (!session) return undefined
  const role = roleOf(a, session.user.id)
  const browserId = session.session.userAgent?.startsWith(WEB_AGENT) ? session.session.userAgent.slice(WEB_AGENT.length) : undefined
  if (browserId !== undefined && !(yield* webLifetime(a, session.session, browserId))) return undefined
  const deviceId = DEVICE_SESSION.exec(session.session.userAgent ?? "")?.[1]
  const live = { id: session.session.id, expiresAt: new Date(session.session.expiresAt).getTime() }
  return role ? { id: session.user.id, role, name: session.user.name, ...(deviceId && { deviceId }), ...(browserId && { browserId }), session: live } : undefined
})
// A browser's session lives idle 12 h and 7 days at most: past the end it's gone; a use pushes the idle end (once a minute).
// Its device row (spec 037) must still be active: a revoked browser is out even if its session row survived.
const webLifetime = Effect.fnUntraced(function* (a: ZorelAuth, s: { token: string; createdAt: Date | string | number; expiresAt: Date | string | number }, deviceId: string) {
  const ctx = yield* inside(a)
  const now = Date.now()
  const device = a.db.query("SELECT state FROM devices WHERE id = ?").get(deviceId) as { state: string } | null
  if (device?.state !== "active" || now - new Date(s.createdAt).getTime() > WEB_ABSOLUTE_MS) {
    yield* Effect.promise(() => ctx.internalAdapter.deleteSession(s.token))
    if (device?.state === "active") a.db.query("UPDATE devices SET state = 'revoked' WHERE id = ?").run(deviceId)
    return false
  }
  if (new Date(s.expiresAt).getTime() - now < WEB_IDLE_MS - 60_000) {
    yield* Effect.promise(() => ctx.internalAdapter.updateSession(s.token, { expiresAt: new Date(now + WEB_IDLE_MS) }))
    a.db.query("UPDATE devices SET used_at = ? WHERE id = ?").run(now, deviceId)
  }
  return true
})
/** A session for a person's device or browser (`userAgent` names which), until `expiresAt`. */
export const startSession = Effect.fn("auth.startSession")(function* (a: ZorelAuth, personId: string, o: { expiresAt: Date; userAgent: string }) {
  const ctx = yield* inside(a)
  return yield* Effect.promise(() => ctx.internalAdapter.createSession(personId, false, o, true))
})
export function roleOf(a: ZorelAuth, userId: string): Role | undefined {
  const row = a.db.query("SELECT role FROM auth_members WHERE userId = ? LIMIT 1").get(userId) as { role: string } | null
  const role = row?.role.split(",")[0]
  return role === "owner" || role === "admin" || role === "member" ? role : undefined
}
export const teamId = (a: ZorelAuth) => (a.db.query("SELECT id FROM auth_organizations LIMIT 1").get() as { id: string } | null)?.id

// The team's name as people read it ("Loja Aurora"), once an admin gave one: the organization is made as "Team"
// (addPerson), which names nothing, so it reads as none.
const UNNAMED_TEAM = "Team"
export function teamName(a: ZorelAuth): string | undefined {
  const row = a.db.query("SELECT name FROM auth_organizations LIMIT 1").get() as { name: string } | null
  return row && row.name !== UNNAMED_TEAM ? row.name : undefined
}
export const renameTeam = (a: ZorelAuth, name: string) => a.db.query("UPDATE auth_organizations SET name = ?").run(name).changes > 0

export const hasOwner = (a: ZorelAuth) => !!a.db.query("SELECT 1 FROM auth_members WHERE role LIKE '%owner%' LIMIT 1").get()

// An e-mail as stored: trimmed, lower case, one @ and a dot after it, at most 254; none when it isn't one or is a placeholder.
export const PLACEHOLDER_EMAIL = /@people\.invalid$/
export function normalizeEmail(v: unknown): string | undefined {
  const e = typeof v === "string" ? v.trim().toLowerCase() : ""
  return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !PLACEHOLDER_EMAIL.test(e) ? e : undefined
}

// A new person from an invite: a name and a role. From the web they come with an e-mail and a password (a credential
// account, hashed by Better Auth's scrypt); from a device, with nothing to sign in with (their device is), and Better
// Auth's schema wants an address, so that one gets a placeholder (.invalid is reserved) until a reset code gives a real
// one. The first one makes the team, as its owner.
// Runs to its end once started: never a person without their team, or without the password they chose.
export const addPerson = Effect.fn("auth.addPerson")(function* (a: ZorelAuth, name: string, role: Role, login?: { email: string; password: string }) {
  const ctx = yield* inside(a)
  return yield* Effect.promise(async () => {
    const user = await ctx.internalAdapter.createUser({ name, email: login?.email ?? `${crypto.randomUUID()}@people.invalid`, emailVerified: false }, { method: "admin" })
    if (login) await ctx.internalAdapter.linkAccount({ userId: user.id, providerId: "credential", accountId: user.id, password: await ctx.password.hash(login.password) })
    const team = teamId(a)
    if (team) await a.auth.api.addMember({ body: { userId: user.id, role, organizationId: team } })
    else await a.auth.api.createOrganization({ body: { name: UNNAMED_TEAM, slug: "team", userId: user.id } })
    return user.id
  })
}, Effect.uninterruptible)

export const emailTaken = (a: ZorelAuth, email: string) => Effect.flatMap(inside(a), (ctx) => Effect.promise(async () => !!(await ctx.internalAdapter.findUserByEmail(email))))
export const hasPlaceholderEmail = (a: ZorelAuth, userId: string) => PLACEHOLDER_EMAIL.test((a.db.query("SELECT email FROM auth_users WHERE id = ?").get(userId) as { email: string } | null)?.email ?? "")

// The person an e-mail and password belong to, else undefined. The same work (and so about the same time) whether the
// address exists or not: an unknown one is checked against a throwaway hash.
let dummy: string | undefined
export const checkPassword = Effect.fn("auth.checkPassword")(function* (a: ZorelAuth, email: string, password: string) {
  const ctx = yield* inside(a)
  const found = yield* Effect.promise(() => ctx.internalAdapter.findUserByEmail(email, { includeAccounts: true }))
  const hash = found?.accounts.find((x) => x.providerId === "credential")?.password
  dummy ??= yield* Effect.promise(() => ctx.password.hash("not-anyones-password"))
  const against = hash ?? dummy
  const ok = yield* Effect.promise(() => ctx.password.verify({ hash: against, password }))
  return ok && hash && found ? found.user.id : undefined
})
// A new password (a credential account made if the person has none), and the e-mail when one is given. Runs to its end
// once started: never the new password with the old address.
export const setCredential = Effect.fn("auth.setCredential")(function* (a: ZorelAuth, userId: string, password: string, email?: string) {
  const ctx = yield* inside(a)
  yield* Effect.promise(async () => {
    const hash = await ctx.password.hash(password)
    const has = a.db.query("SELECT 1 FROM auth_accounts WHERE userId = ? AND providerId = 'credential'").get(userId)
    if (has) await ctx.internalAdapter.updatePassword(userId, hash)
    else await ctx.internalAdapter.linkAccount({ userId, providerId: "credential", accountId: userId, password: hash })
    if (email) await ctx.internalAdapter.updateUser(userId, { email, emailVerified: false })
  })
}, Effect.uninterruptible)
// Ends a person's sessions (all, or all but one); the ids that went, for closing their sockets.
// The browsers among them are devices that end with their session (spec 037): their rows are marked revoked.
export function dropSessions(a: ZorelAuth, personId: string, except?: string): string[] {
  const rows = a.db.query("SELECT id, userAgent FROM auth_sessions WHERE userId = ? AND id != ?").all(personId, except ?? "") as Array<{ id: string; userAgent: string | null }>
  a.db.query("DELETE FROM auth_sessions WHERE userId = ? AND id != ?").run(personId, except ?? "")
  for (const r of rows) if (r.userAgent?.startsWith(WEB_AGENT)) endBrowser(a, r.userAgent.slice(WEB_AGENT.length), personId, "signed out")
  return rows.map((r) => r.id)
}
// A browser device's end: its row revoked (it leaves the list) and an audit row. Its session goes with the caller.
export function endBrowser(a: ZorelAuth, deviceId: string, actorId: string, why: string) {
  const d = a.db.query("SELECT name, person_id FROM devices WHERE id = ? AND kind = 'browser' AND state = 'active'").get(deviceId) as { name: string; person_id: string } | null
  if (!d) return
  a.db.query("UPDATE devices SET state = 'revoked' WHERE id = ?").run(deviceId)
  auditRaw(a.db, { action: "device.revoked", actorId, target: { type: "device", id: deviceId, name: `${d.name} (${why})` } })
}
// What to call a browser: "Chrome on macOS" from its User-Agent (a person can rename it).
export function browserName(ua: string | undefined): string {
  const u = ua ?? ""
  const app = /Edg\//.test(u) ? "Edge" : /OPR\/|Opera/.test(u) ? "Opera" : /Firefox\//.test(u) ? "Firefox" : /Chrome\/|CriOS/.test(u) ? "Chrome" : /Safari\//.test(u) ? "Safari" : undefined
  const os = /Android/.test(u) ? "Android" : /iPhone|iPad|iOS/.test(u) ? "iOS" : /Windows/.test(u) ? "Windows" : /Mac OS X|Macintosh/.test(u) ? "macOS" : /Linux|X11/.test(u) ? "Linux" : undefined
  return app && os ? `${app} on ${os}` : (app ?? "Browser")
}
