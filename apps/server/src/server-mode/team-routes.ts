// The team on a server (spec 014, M2): who's in it, invites (a code typed in the app, a day, the role fixed when made),
// a code for someone's new device when they lost theirs, roles, and removing someone, which cuts their access at once.
// Better Auth keeps the members; Zorel adds the last owner, removing the person's sessions and whatever else they held
// (devices, routines: onRemoved).
import { TeamRename } from "@zorel/contracts/routes"
import { Effect, Layer, Option, Schema } from "effect"
import { HttpRouter, type HttpServerRequest, HttpServerResponse } from "effect/http"
import { auditRaw, normalizeEmail, personOf, renameTeam, type Role, roleOf, type SignedIn, teamName, type ZorelAuth } from "./auth"
import { pathId } from "#server/http/path-id"
import { ENDED, LiveSessions } from "./live-sessions"
import { codeHash, issueCode, pairingOffer } from "#server/devices/pairing"

const decodeRename = Schema.decodeUnknownOption(TeamRename)

const ROLES = new Set<Role>(["owner", "admin", "member"])
const reply = (body: unknown, status = 200) => HttpServerResponse.jsonUnsafe(body, { status })
const bodyOf = (req: HttpServerRequest.HttpServerRequest) => Effect.orElseSucceed(req.json, () => ({})) as Effect.Effect<Record<string, unknown>>
const INVITE_MS = 24 * 60 * 60 * 1000 // an invite lasts a day (FR-005)
const owners = (a: ZorelAuth) => (a.db.query("SELECT COUNT(*) AS n FROM auth_members WHERE role LIKE '%owner%'").get() as { n: number }).n

// `live`: the open sockets (live-sessions.ts), cut when someone is removed or their role or projects change. `server`:
// its address and identity key's fingerprint, for the QR and link of an invite or a code for a lost device.
export function teamRoutes<R = never>(a: ZorelAuth, onRemoved: (userId: string) => Effect.Effect<void, never, R> = () => Effect.void, live = new LiveSessions(), server?: { url: string; fp: string; web?: boolean }) {
  const offer = (made: { code: string; expiresAt: number }, webInvite: boolean) => {
    if (!server) return made
    const pairing = pairingOffer(made, server)
    return { ...pairing, web: webInvite && server.web ? pairing.web : null }
  }
  // The signed-in person, else 401; an admin action also needs an admin.
  const who = (req: HttpServerRequest.HttpServerRequest, admin: boolean) =>
    personOf(a, req.headers).pipe(
      Effect.map((p): SignedIn | { error: number; code: string } => {
        if (!p) return { error: 401, code: "signed_out" }
        if (!admin) return p
        return p.role === "member" ? { error: 403, code: "admins_only" } : p
      })
    )
  const log = (actor: SignedIn, action: string, target: { type: string; id: string; name: string }) => auditRaw(a.db, { action, actorId: actor.id, target })

  const Team = HttpRouter.add("GET", "/api/team", (req) =>
    Effect.gen(function* () {
      const me = yield* who(req, false)
      if ("error" in me) return reply({ error: me.code }, me.error)
      const members = a.db.query("SELECT m.userId AS userId, m.role AS role, m.createdAt AS since, u.name AS name FROM auth_members m JOIN auth_users u ON u.id = m.userId ORDER BY m.createdAt").all()
      // Open invites: their role and when they end (the code itself was shown once; only its hash is kept).
      const invitations = me.role === "member" ? [] : a.db.query("SELECT hash AS id, role, email, expires_at AS expiresAt FROM pairing_codes WHERE role IS NOT NULL AND used = 0 AND expires_at > ? ORDER BY expires_at").all(Date.now())
      return reply({ me: { id: me.id, role: me.role }, name: teamName(a) ?? null, members, invitations })
    })
  )

  // The team's name (admins): what the phone shows before the address ("Loja Aurora"). One line of plain text: no
  // control characters and no invisible format ones (U+202E would turn the name around on the pairing screen).
  const Rename = HttpRouter.add("PATCH", "/api/team", (req) =>
    Effect.gen(function* () {
      const me = yield* who(req, true)
      if ("error" in me) return reply({ error: me.code }, me.error)
      const body = yield* bodyOf(req)
      const typed = typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim() : ""
      const name = Option.getOrUndefined(decodeRename({ name: typed }))?.name
      if (!name || /[\p{Cc}\p{Cf}]/u.test(name)) return reply({ error: "invalid" }, 400)
      const before = teamName(a) ?? ""
      if (!renameTeam(a, name)) return reply({ error: "no_team" }, 409)
      log(me, "team.renamed", { type: "team", id: "team", name: `${before} → ${name}` })
      return reply({ name })
    })
  )

  // Someone who could invite no longer can: a code they kept would let them back in. Codes don't say who made them, so
  // every one still open goes.
  const dropInvitations = (was: Role) => void (was !== "member" && a.db.query("DELETE FROM pairing_codes WHERE role IS NOT NULL AND used = 0").run())

  // An invite: a code, shown once, that makes a new person with this role on the device that claims it.
  const Invite = HttpRouter.add("POST", "/api/team/invitations", (req) =>
    Effect.gen(function* () {
      const me = yield* who(req, true)
      if ("error" in me) return reply({ error: me.code }, me.error)
      const body = yield* bodyOf(req)
      const role = body.role as Role
      if (!ROLES.has(role)) return reply({ error: "invalid" }, 400)
      if (role === "owner" && me.role !== "owner") return reply({ error: "owners_only" }, 403) // only an owner makes owners
      // An invitation is for one person, so for one e-mail address given up front (the web sign-up refuses another).
      const email = normalizeEmail(body.email)
      if (!email) return reply({ error: "invalid_email" }, 400)
      const made = issueCode(a.db, { role }, INVITE_MS, undefined, email)
      log(me, "team.invited", { type: "invitation", id: codeHash(made.code), name: role })
      return reply(offer(made, true))
    })
  )

  const CancelInvite = HttpRouter.add("DELETE", "/api/team/invitations/:id", (req) =>
    Effect.gen(function* () {
      const me = yield* who(req, true)
      if ("error" in me) return reply({ error: me.code }, me.error)
      const id = pathId(req, -1)
      a.db.query("DELETE FROM pairing_codes WHERE hash = ? AND role IS NOT NULL").run(id)
      log(me, "team.invite_cancelled", { type: "invitation", id, name: id })
      return reply({ ok: true })
    })
  )

  // Someone lost their devices: an admin makes them a code for a new one (an owner's only by an owner).
  const DeviceCode = HttpRouter.add("POST", "/api/team/members/:userId/code", (req) =>
    Effect.gen(function* () {
      const me = yield* who(req, true)
      if ("error" in me) return reply({ error: me.code }, me.error)
      const userId = pathId(req, -2)
      const role = roleOf(a, userId)
      if (!role) return reply({ error: "not_found" }, 404)
      if (role === "owner" && me.role !== "owner") return reply({ error: "owners_only" }, 403)
      log(me, "device.code_made", { type: "person", id: userId, name: userId })
      const made = issueCode(a.db, { personId: userId })
      return reply(offer(made, false))
    })
  )

  const ChangeRole = HttpRouter.add("PATCH", "/api/team/members/:userId", (req) =>
    Effect.gen(function* () {
      const me = yield* who(req, true)
      if ("error" in me) return reply({ error: me.code }, me.error)
      const userId = pathId(req, -1)
      const role = (yield* bodyOf(req)).role as Role
      const current = roleOf(a, userId)
      if (!current || !ROLES.has(role)) return reply({ error: "invalid" }, 400)
      if ((role === "owner" || current === "owner") && me.role !== "owner") return reply({ error: "owners_only" }, 403)
      if (current === "owner" && role !== "owner" && owners(a) <= 1) return reply({ error: "last_owner" }, 409) // always one owner
      a.db.query("UPDATE auth_members SET role = ? WHERE userId = ?").run(role, userId)
      if (role !== current && role !== "owner") dropInvitations(current)
      live.end({ personId: userId }, ENDED.changed) // their sockets reconnect with the new role
      log(me, "team.role_changed", { type: "person", id: userId, name: `${current} → ${role}` })
      return reply({ ok: true })
    })
  )

  // Removing someone: their membership, every session (open pages and devices sign out at once), and onRemoved.
  const Remove = Layer.unwrap(Effect.map(Effect.context<R>(), (services) =>
    HttpRouter.add("DELETE", "/api/team/members/:userId", (req) =>
      Effect.gen(function* () {
        const me = yield* who(req, true)
        if ("error" in me) return reply({ error: me.code }, me.error)
        const userId = pathId(req, -1)
        const current = roleOf(a, userId)
        if (!current) return reply({ error: "not_found" }, 404)
        if (current === "owner" && me.role !== "owner") return reply({ error: "owners_only" }, 403)
        if (current === "owner" && owners(a) <= 1) return reply({ error: "last_owner" }, 409)
        a.db.query("DELETE FROM auth_members WHERE userId = ?").run(userId)
        dropInvitations(current)
        a.db.query("DELETE FROM auth_sessions WHERE userId = ?").run(userId)
        live.end({ personId: userId }, ENDED.removed) // and the sockets those sessions opened close now

        yield* onRemoved(userId).pipe(Effect.provideContext(services), Effect.catchCause((cause) => Effect.logWarning("removal cleanup failed", cause)))
        log(me, "team.member_removed", { type: "person", id: userId, name: userId })
        return reply({ ok: true })
      })
    )
  ))

  // Who's in a project (admins manage it): members see its chats, files and agents; owners and admins see every project.
  const projectOf = (req: HttpServerRequest.HttpServerRequest) => pathId(req, 4)
  const ProjectMembers = HttpRouter.add("GET", "/api/team/projects/:id/members", (req) =>
    Effect.gen(function* () {
      const me = yield* who(req, false)
      if ("error" in me) return reply({ error: me.code }, me.error)
      return reply({ members: (a.db.query("SELECT person_id AS personId FROM project_members WHERE project_id = ?").all(projectOf(req)) as Array<{ personId: string }>).map((m) => m.personId) })
    })
  )
  const SetProjectMember = HttpRouter.add("PUT", "/api/team/projects/:id/members", (req) =>
    Effect.gen(function* () {
      const me = yield* who(req, false)
      if ("error" in me) return reply({ error: me.code }, me.error)
      if (me.role === "member") return reply({ error: "admins_only" }, 403)
      const body = yield* bodyOf(req)
      const personId = typeof body.personId === "string" ? body.personId : ""
      if (!roleOf(a, personId)) return reply({ error: "invalid" }, 400)
      const project = projectOf(req)
      if (body.member === true) a.db.query("INSERT OR IGNORE INTO project_members (project_id, person_id, added_at) VALUES (?, ?, ?)").run(project, personId, Date.now())
      else a.db.query("DELETE FROM project_members WHERE project_id = ? AND person_id = ?").run(project, personId)
      live.end({ personId }, ENDED.changed) // what they see changed: their sockets reconnect to see it
      log(me, body.member === true ? "team.project_member_added" : "team.project_member_removed", { type: "project", id: project, name: personId })
      return reply({ ok: true })
    })
  )

  return Layer.mergeAll(Team, Rename, Invite, CancelInvite, DeviceCode, ChangeRole, Remove, ProjectMembers, SetProjectMember)
}
