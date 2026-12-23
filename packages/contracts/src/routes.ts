// JSON bodies of the routes outside HttpApi (raw uploads and downloads, spec 019 typed them for every client). The
// sockets are in browser.ts and terminal.ts; the RPC in events.ts. Team, device and sign-in routes on a team server
// come with the native client's team servers (spec 019 T047).
import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"

// Any of these routes failing: a code the client translates.
export const RouteError = Schema.Struct({ error: Schema.String })
export type RouteError = typeof RouteError.Type

// POST /api/chats/:id/attachments takes the raw file (name URI-encoded in x-file-name, type in content-type) and
// answers the contract's Attachment. GET /api/attachments/:id answers the file itself.
export const ATTACHMENT_NAME_HEADER = "x-file-name"

// GET /api/workspace/import: whether an import waits for the next start. POST (the export's .tar.gz as the body)
// answers it with what the file holds; DELETE drops it (204). GET /api/workspace/export answers the .tar.gz.
export const WorkspaceImport = Schema.Struct({ pending: Schema.Boolean, projects: Schema.optional(Schema.Number), chats: Schema.optional(Schema.Number) })
export type WorkspaceImport = typeof WorkspaceImport.Type

// PATCH /api/team (admins): the team's name, as people read it.
export const TEAM_NAME_MAX = 60
export const TeamRename = Schema.Struct({ name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(TEAM_NAME_MAX)) })
export type TeamRename = typeof TeamRename.Type

// GET /api/team (a team server only; served by its own route, not the main Api): who you are, the team's name, its
// people with their names, and for admins the open invites (their codes were shown once). TeamApi types it for a
// client (the phone's typed client) without the local server having to serve it.
export const TeamRole = Schema.Literals(["owner", "admin", "member"])
export const PROFILE_PHOTO_SIZE = 128
export const PROFILE_PHOTO_MAX_BYTES = 96 * 1024
export const PROFILE_USAGE_DAYS = 365 // a year of days, for the activity map

export interface WebProfile {
  name: string
  role: typeof TeamRole.Type
  photo: string | null
  usage: {
    tokens: number
    replies: number
    estimatedCost: number | null
    unpricedTokens: number
    days: Array<{ day: number; tokens: number }>
    peakTokens: number // tokens on the busiest day
    longestTurnMs: number // the longest finished reply, start to end
    longestStreak: number // most consecutive days with activity
    currentStreak: number // consecutive days with activity up to today (or yesterday, if today is still empty)
    activeDays: number
  }
}

export const TeamMember = Schema.Struct({ userId: Schema.String, role: Schema.String, since: Schema.Union([Schema.String, Schema.Number]), name: Schema.String })
export type TeamMember = typeof TeamMember.Type
export const TeamView = Schema.Struct({
  me: Schema.Struct({ id: Schema.String, role: TeamRole }),
  name: Schema.NullOr(Schema.String),
  members: Schema.Array(TeamMember),
  invitations: Schema.Array(Schema.Struct({ id: Schema.String, role: Schema.String, email: Schema.NullOr(Schema.String), expiresAt: Schema.Number }))
}).annotate({ identifier: "TeamView" })
export type TeamView = typeof TeamView.Type
export const TeamApi = HttpApi.make("team").add(HttpApiGroup.make("team").add(HttpApiEndpoint.get("get", "/api/team", { success: TeamView })))

// GET /api/server: only a team server has it (a local one answers the web app instead). It's open (a device reads it
// before it has a session), so it says only what a pairing screen needs: whether a first owner is still missing and,
// once an admin named the team, its name ("Loja Aurora" before the address), and the fingerprint of its identity key
// (the one in every invite link and QR), so a device holding an invite sees it reached that server before it spends
// the code. The claim's signed answer is still the check that counts: this one is only said, not proven.
export const ServerInfo = Schema.Struct({
  mode: Schema.Literal("server"),
  needsOwner: Schema.Boolean,
  name: Schema.optional(Schema.String.check(Schema.isMaxLength(TEAM_NAME_MAX))),
  fingerprint: Schema.optional(Schema.String)
})
export type ServerInfo = typeof ServerInfo.Type

// What a device is, as it said when it claimed its code (POST /api/devices/claim `kind`; absent: a computer). A phone
// signs its sensitive requests (capabilities.ts). GET /api/devices lists each with it.
// "browser" (spec 037): a web sign-in, with no key: its session is the device.
export const DeviceKind = Schema.Literals(["phone", "computer", "browser"])
export type DeviceKind = typeof DeviceKind.Type
export const DeviceSummary = Schema.Struct({
  id: Schema.String,
  personId: Schema.String,
  name: Schema.String,
  kind: DeviceKind,
  state: Schema.Literals(["active", "revoked"]),
  createdAt: Schema.Number,
  usedAt: Schema.NullOr(Schema.Number)
}).annotate({ identifier: "DeviceSummary" })
export type DeviceSummary = typeof DeviceSummary.Type
