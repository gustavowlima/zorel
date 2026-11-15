// Identity in server mode (spec 014, research R1–R4): Better Auth on the same SQLite file through its own connection,
// its tables prefixed auth_, telemetry off. It keeps the people, their sessions and the team (one organization, roles
// owner / admin / member). Nobody has a password, an e-mail or a passkey: a person is their devices (devices.ts),
// each holding its own key, and every session is one a device signed for (an hour long). People join by an invite
// code typed in the app (pairing.ts). Zorel owns who a request is (Actor) and everything about resources.
import { Database } from "bun:sqlite"
import { betterAuth } from "better-auth"
import { getMigrations } from "better-auth/db/migration"
import { bearer, organization } from "better-auth/plugins"
import type { ServerMode } from "./server-mode.ts"

export type Role = "owner" | "admin" | "member"
export interface Person {
  readonly id: string
  readonly role: Role
}
export interface SignedIn extends Person {
  readonly name: string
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

export const SESSION_MS = 60 * 60 * 1000 // a device's session: an hour, then it signs for a new one

export function makeAuth(o: { dbPath: string; secret: string; mode: ServerMode }) {
  const db = new Database(o.dbPath)
  db.exec("PRAGMA journal_mode = WAL")
  db.exec("PRAGMA busy_timeout = 5000") // Zorel's own connection writes the same file
  const origin = o.mode.publicUrl.origin
  const auth = betterAuth({
    database: db,
    baseURL: origin,
    basePath: "/api/auth",
    secret: o.secret,
    trustedOrigins: [origin],
    telemetry: { enabled: false },
    user: { modelName: "auth_users" },
    // A device's session lasts its hour and no more (devices.ts signs for a new one): Better Auth's defaults (7 days,
    // extended on use) would keep a stolen token alive for a week.
    session: { modelName: "auth_sessions", expiresIn: SESSION_MS / 1000, disableSessionRefresh: true },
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
    ]
  })
  return { auth, db }
}
export type ZorelAuth = ReturnType<typeof makeAuth>

// Its own tables, created or updated at start (after Zorel's migrations; Zorel never writes them).
export const migrateAuth = async (a: ZorelAuth) => (await getMigrations(a.auth.options)).runMigrations()

// Who a request is: its session (cookie, or a device's bearer) and their role in the team; none when signed out or no
// longer a member (removed people keep no access even if a session survived). Whether it's a device comes from the
// session itself, however the token arrived, not from which header carried it.
const DEVICE_SESSION = /^device:(.+)$/
export async function personOf(a: ZorelAuth, headers: Headers): Promise<SignedIn | undefined> {
  const session = await a.auth.api.getSession({ headers }).catch(() => null)
  if (!session) return undefined
  const role = roleOf(a, session.user.id)
  const deviceId = DEVICE_SESSION.exec(session.session.userAgent ?? "")?.[1]
  const live = { id: session.session.id, expiresAt: new Date(session.session.expiresAt).getTime() }
  return role ? { id: session.user.id, role, name: session.user.name, ...(deviceId && { deviceId }), session: live } : undefined
}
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

// A new person from an invite: a name and a role, nothing to sign in with (their device is). Better Auth wants an
// e-mail, so each gets one that can't be anyone's (.invalid is reserved). The first one makes the team, as its owner.
export async function addPerson(a: ZorelAuth, name: string, role: Role): Promise<string> {
  const ctx = await a.auth.$context
  const user = await ctx.internalAdapter.createUser({ name, email: `${crypto.randomUUID()}@people.invalid`, emailVerified: false }, { method: "admin" })
  const team = teamId(a)
  if (team) await a.auth.api.addMember({ body: { userId: user.id, role, organizationId: team } })
  else await a.auth.api.createOrganization({ body: { name: UNNAMED_TEAM, slug: "team", userId: user.id } })
  return user.id
}
