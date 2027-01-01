// What a device's session may do on a team server, and what it must sign (security review S3/S4; the user's rule in
// paridade-celular-desktop.md: the phone does everything the computer does, sensitive steps signed + biometrics).
// One table, read by the server's guard (it enforces) and by the phone (it knows when to ask for biometrics and sign):
//   read   — conversations, lists, usage, memory, the activity log: free;
//   work   — send, stop, create a chat, attach, keep or forget a memory: free;
//   decide — approve, take the browser, open a terminal, run something on the server: signed by the device;
//   global — what changes for everyone (an agent's access, connectors, the team, AI accounts, deleting): signed.
// A route that changes something and isn't listed is `global`: signed until someone classifies it (a test lists every
// contract endpoint, so a new one is classified on purpose).
// The signature is generic: any request carries it in three headers (below), over a canonical text binding the device,
// the method, the path with its query, a hash of the body, the time and a one-use nonce.

export type Capability = "read" | "work" | "decide" | "global"
export const SIGNED_CAPABILITIES: ReadonlySet<Capability> = new Set(["decide", "global"])

type Context = { readonly body?: unknown; readonly deviceId?: string | undefined; readonly upgrade?: boolean | undefined }
type Rule = readonly [method: string, path: string, capability: Capability | ((params: ReadonlyArray<string>, ctx: Context) => Capability)]

// Fields that make a change apply to everyone (an agent's reach, a project's folder or shared browser, who's in it).
const has = (body: unknown, keys: ReadonlyArray<string>) => typeof body === "object" && body !== null && keys.some((k) => k in body)
// A chat's access or account override its agents' own: global, when creating it as when changing it.
const chatAccess = (_: ReadonlyArray<string>, ctx: Context): Capability => (has(ctx.body, ["access", "accountId"]) ? "global" : "work")
const projectChange = (_: ReadonlyArray<string>, ctx: Context): Capability =>
  has(ctx.body, ["path", "repository", "sharedBrowser", "agentIds", "teamIds"]) ? "global" : "work"
// Keeping, discarding, forgetting (its state) or rewording a memory is work; moving it to another owner (into a
// project everyone there reads) or changing which agents get it is global. Creating one is work only in one's own scope.
const memoryPatch = (_: ReadonlyArray<string>, ctx: Context): Capability => (has(ctx.body, ["scope", "agents"]) ? "global" : "work")
const memoryCreate = (_: ReadonlyArray<string>, ctx: Context): Capability => {
  const body = ctx.body
  const own = typeof body === "object" && body !== null && "scope" in body && body.scope === "user"
  return own && !has(body, ["agents"]) ? "work" : "global"
}
// Removing a device: this one itself ("Disconnect this phone") is work; any other is global.
const deviceRemoval = (params: ReadonlyArray<string>, ctx: Context): Capability => (params[0] === ctx.deviceId ? "work" : "global")

export const CAPABILITY_ROUTES: ReadonlyArray<Rule> = [
  // ---------- work: the conversation and one's own work ----------
  ["POST", "/api/activity", "work"],
  ["POST", "/api/dictation", "work"], // one's own voice into text, kept nowhere
  ["POST", "/api/today/read", "work"],
  ["POST", "/api/chats", chatAccess], // project, agents, model; with its own access, account or backups: global
  ["POST", "/api/tasks", "work"], // a task by hand, the person's own work in a chat they see (spec 030)
  ["POST", "/api/tasks/:id/start", "work"],
  ["DELETE", "/api/tasks/:id", "work"], // like closing one: it stops the task's turns, and its conversations stay
  ["PATCH", "/api/tasks/:id", "work"], // closing or reopening a task is the person's own choice; no turn stops (spec 027)
  ["POST", "/api/suggestions/:id/start", "work"], // one's own suggestion becomes a private channel and a task (spec 030)
  ["POST", "/api/suggestions/:id/hide", "work"],
  ["PUT", "/api/web/profile/photo", "work"], // only the signed-in person's own photo
  ["PUT", "/api/web/push", "work"], // notices to the browser that asks, about its own person's chats
  ["PUT", "/api/suggestions/setting", "work"], // the person's own choice about their own accounts (asked in the phone's pairing, unsigned)
  // The person's own logins (spec 048): what an agent may sign in as is a decision, signed like an approval.
  ["POST", "/api/vault", "decide"],
  ["PATCH", "/api/vault/:id", "decide"],
  ["DELETE", "/api/vault/:id", "decide"],
  ["POST", "/api/vault/:id/sign-out", "decide"],
  // A token for a program outside Zorel (spec 064): who may read or change the person's artifacts is a decision.
  ["POST", "/api/programs", "decide"],
  ["DELETE", "/api/programs/:id", "decide"],
  // WhatsApp (spec 065): a linked number is the person's own voice, so linking it is the machine owner's; which agent answers whom is a decision.
  ["POST", "/api/whatsapp/numbers", "global"],
  ["POST", "/api/whatsapp/numbers/:id/link", "global"],
  ["PATCH", "/api/whatsapp/numbers/:id", "global"],
  ["DELETE", "/api/whatsapp/numbers/:id", "global"],
  ["POST", "/api/whatsapp/numbers/:id/conversations", "decide"],
  ["PUT", "/api/whatsapp/conversations/:id/agent", "decide"],
  ["POST", "/api/whatsapp/conversations/:id/messages", "decide"],
  ["POST", "/api/whatsapp/conversations/:id/messages/:messageId/hear", "decide"],
  ["POST", "/api/whatsapp/conversations/:id/pause", "decide"],
  ["POST", "/api/whatsapp/conversations/:id/resume", "decide"],
  ["POST", "/api/whatsapp/conversations/:id/seen", "work"], // only this person's own unread mark
  ["PUT", "/api/chats/:id/people", "work"], // a channel's members; the handler checks it's an owner (or a member leaving)
  ["POST", "/api/meetings", "decide"], // sends a bot into a call: other people are listened to and transcribed (spec 049)
  ["DELETE", "/api/meetings/:id", "work"], // leaving a call
  ["POST", "/api/meetings/:id/retry", "decide"], // sends the bot into the call again, as starting one does
  ["POST", "/api/agenda/meetings", "decide"], // writes to the person's calendar and invites other people (spec 031)
  ["PATCH", "/api/agenda/meetings/:id", "decide"],
  ["DELETE", "/api/agenda/meetings/:id", "decide"],
  ["POST", "/api/agenda/meetings/:id/conference", "decide"],
  ["POST", "/api/agenda/meetings/now", "global"],
  ["PUT", "/api/settings/meetings", "global"],
  ["POST", "/api/settings/meetings/browser", "global"],
  ["POST", "/api/settings/meetings/models/:id", "global"],
  ["DELETE", "/api/settings/meetings/models/:id", "global"],
  ["PUT", "/api/meetings/:id/title", "global"],
  ["PUT", "/api/meetings/:id/notes", "global"],
  ["POST", "/api/meetings/:id/notes/revise", "global"],
  ["POST", "/api/meetings/:id/notes/generate", "global"],
  ["POST", "/api/meetings/:id/items/extract", "global"],
  ["POST", "/api/meetings/:id/items/accept", "global"],
  ["PUT", "/api/meetings/:id/items/status", "global"],
  ["DELETE", "/api/meetings/:id/record", "global"], // deletes a finished meeting with its transcript, notes and points
  ["POST", "/api/agenda/google/connect", "work"], // the person's own Google sign-in (spec 032)
  ["DELETE", "/api/agenda/google", "work"],
  ["PUT", "/api/agenda/google/client", "global"], // Zorel's Google OAuth client for everyone here (spec 032; admins only)
  ["DELETE", "/api/agenda/google/client", "global"],
  ["PATCH", "/api/chats/:id", chatAccess], // title, model, members; its agents' access, account or backups: global
  ["PUT", "/api/chats/order", "work"],
  ["PUT", "/api/projects/order", "work"],
  ["POST", "/api/chats/:id/attachments", "work"],
  // Artifacts (spec 044): making, trashing and versioning one's own work is work; deleting for good and who may see it are global.
  ["POST", "/api/artifacts", "work"],
  ["PUT", "/api/artifacts/:id/chats/:chatId", "work"],
  ["POST", "/api/artifacts/:id/trash", "work"],
  ["POST", "/api/artifacts/:id/untrash", "work"],
  ["PUT", "/api/artifacts/:id/title", "work"],
  // Folders (spec 044): filing and naming are the person's own work; sharing or deleting a folder is global, like an artifact's.
  ["PUT", "/api/artifacts/:id/folder", "work"],
  ["POST", "/api/artifact-folders", "work"],
  ["PUT", "/api/artifact-folders/:id/name", "work"],
  ["PUT", "/api/artifact-folders/:id/parent", "work"],
  ["PUT", "/api/artifact-folders/:id/share", "global"],
  ["DELETE", "/api/artifact-folders/:id", "global"],
  ["POST", "/api/artifacts/:id/versions/:n/restore", "work"],
  ["PUT", "/api/artifacts/:id/versions/:n/name", "work"],
  ["POST", "/api/artifacts/:id/versions/:n/copy", "work"],
  // Comments (specs/044-artifacts/comments.md): writing in a thread is the person's own work; the service checks the artifact's level.
  ["POST", "/api/artifacts/:id/threads", "work"],
  ["POST", "/api/artifacts/:id/threads/:t/comments", "work"],
  ["PATCH", "/api/artifacts/:id/threads/:t/comments/:c", "work"],
  ["DELETE", "/api/artifacts/:id/threads/:t/comments/:c", "work"],
  ["DELETE", "/api/artifacts/:id/threads/:t", "work"],
  ["POST", "/api/artifacts/:id/threads/:t/resolve", "work"],
  ["POST", "/api/artifacts/:id/threads/:t/reopen", "work"],
  ["PUT", "/api/artifacts/:id/threads/:t/orphan", "work"],
  ["PUT", "/api/artifacts/:id/threads/:t/anchor", "work"], // moving a board pin
  ["POST", "/api/comments/inbox/read", "work"],
  ["DELETE", "/api/artifacts/:id", "global"],
  ["PUT", "/api/artifacts/:id/share", "global"],
  ["POST", "/api/chats/:id/consolidate", "work"],
  ["POST", "/api/chats/:id/rewind", "work"],
  ["POST", "/api/chats/:id/git/draft", "work"], // a commit message drafted, nothing written
  ["DELETE", "/api/chats/:id/servers/:pid", "work"], // stopping the chat's dev server
  ["DELETE", "/api/chats/:id/terminals/:terminal", "work"], // closing a terminal
  ["POST", "/api/chats/:id/waits/:wait/stop", "work"], // stopping a command an agent left running
  ["POST", "/api/agents/improve-instructions", "work"],
  ["POST", "/api/agents/draft", "work"], // spec 042: a draft only, nothing saved; creating it is POST /api/agents (global)
  ["POST", "/api/projects", projectChange], // a name and a brief; with a folder or a repository on the server: global
  ["PATCH", "/api/projects/:id", projectChange],
  ["POST", "/api/memories", memoryCreate], // in one's own scope; for a project, an agent or chosen agents: global
  ["PATCH", "/api/memories/:id", memoryPatch], // keep, discard, forget (state) or reword; another owner or agents: global
  ["POST", "/api/memories/:id/restore", "work"],
  ["POST", "/api/memories/map/links", "work"],
  ["POST", "/api/memories/map/links/remove", "work"],
  ["POST", "/api/pages", "work"],
  ["PATCH", "/api/pages/:id", "work"], // every change is a version that can be restored
  ["POST", "/api/pages/:id/versions/:n/restore", "work"],
  // Running an existing routine, or checking what its trigger would see, is work. Creating or changing one decides
  // what runs later with no one watching; a test step or a test delivery acts or sends now: decide (below).
  ["POST", "/api/routines/:id/run", "work"],
  ["POST", "/api/routines/:id/flow/test-trigger", "work"],
  ["POST", "/api/routines/test-trigger", "work"],
  ["POST", "/api/mcp/:id/options", "work"], // a connector's choices for a step, read only
  ["DELETE", "/api/devices/:id", deviceRemoval],

  // ---------- decide: approving, controlling, running something on the server ----------
  ["POST", "/api/approvals/:id", "decide"],
  ["POST", "/api/routines/:id/runs/:runId/resolve", "decide"], // a run's "Ask me", like an approval
  ["POST", "/api/routines", "decide"],
  ["PATCH", "/api/routines/:id", "decide"],
  ["PUT", "/api/routines/:id/flow", "decide"],
  ["POST", "/api/routines/:id/delivery/test", "decide"], // sends a message now
  ["POST", "/api/routines/:id/flow/test-step", "decide"], // runs one step now, connectors included
  ["POST", "/api/turns/:id/undo", "decide"], // puts the project's files back
  ["PUT", "/api/chats/:id/file", "decide"], // writes a file in the project
  ["POST", "/api/chats/:id/fs", "decide"], // moves or deletes files
  ["POST", "/api/chats/:id/open", "decide"], // opens something on the server's computer
  ["POST", "/api/chats/:id/preview", "decide"], // runs the project's dev server
  ["POST", "/api/chats/:id/git/branch", "decide"],
  ["POST", "/api/chats/:id/git/checkout", "decide"], // the folder moves to another branch: the changes come along
  ["POST", "/api/chats/:id/git/commit", "decide"],
  ["POST", "/api/chats/:id/git/pr", "decide"],
  ["POST", "/api/chats/:id/git/push", "decide"],
  ["POST", "/api/chats/:id/worktree", "decide"],
  ["DELETE", "/api/chats/:id/worktree", "decide"],
  ["POST", "/api/chats/:id/agents/:agentId/worktree/merge", "decide"],
  ["DELETE", "/api/chats/:id/agents/:agentId/worktree", "decide"],
  ["DELETE", "/api/processes/servers/:pid", "decide"],
  ["DELETE", "/api/processes/connections/:id", "decide"],
  ["DELETE", "/api/processes/sessions/:key", "decide"],
  ["POST", "/api/computer/:id/start", "decide"],
  ["POST", "/api/computer/:id/restart", "decide"],
  ["POST", "/api/computer/:id/open", "decide"],
  ["GET", "/api/terminals", (_, ctx) => (ctx.upgrade ? "decide" : "read")], // opening a terminal (the socket)
  // The device routes that check their own signature (devices.ts): decide, signed by the route itself.
  ["POST", "/api/devices/:id/approve", "decide"],
  ["POST", "/api/devices/:id/pair", "decide"],

  // ---------- global: what changes for everyone ----------
  ["DELETE", "/api/chats/:id", "global"],
  ["DELETE", "/api/projects/:id", "global"],
  ["POST", "/api/agents", "global"],
  ["PATCH", "/api/agents/:id", "global"],
  ["DELETE", "/api/agents/:id", "global"],
  ["POST", "/api/agents/:id/versions/:n/restore", "global"],
  ["POST", "/api/teams", "global"],
  ["PATCH", "/api/teams/:id", "global"],
  ["DELETE", "/api/teams/:id", "global"],
  ["DELETE", "/api/memories/:id", "global"], // deleted for good (forgetting is a state: work)
  ["DELETE", "/api/pages/:id", "global"],
  ["DELETE", "/api/routines/:id", "global"],
  ["DELETE", "/api/routines/:id/runs", "global"],
  ["POST", "/api/accounts", "global"],
  ["PATCH", "/api/accounts/:id", "global"],
  ["DELETE", "/api/accounts/:id", "global"],
  ["POST", "/api/accounts/:id/limits", "global"],
  ["POST", "/api/accounts/:id/login", "global"],
  ["POST", "/api/accounts/:id/login/code", "global"],
  ["POST", "/api/mcp", "global"],
  ["PATCH", "/api/mcp/:id", "global"],
  ["DELETE", "/api/mcp/:id", "global"],
  ["POST", "/api/mcp/:id/sign-in", "global"],
  ["PUT", "/api/mcp/:id/credentials", "global"],
  ["PUT", "/api/keys/:name", "global"],
  ["PUT", "/api/pause", "global"],
  ["PATCH", "/api/skills/files", "global"],
  ["PUT", "/api/channels/telegram/agent", "global"],
  ["POST", "/api/channels/telegram/pair", "global"],
  ["DELETE", "/api/channels/telegram/users", "global"],
  ["POST", "/api/preferences/failover-terms", "global"],
  ["PUT", "/api/preferences/failover", "global"],
  ["PUT", "/api/preferences/max-per-chat", "global"],
  ["PUT", "/api/preferences/max-open-tasks", "global"],
  ["PUT", "/api/preferences/max-running", "global"],
  ["PUT", "/api/preferences/max-automatic", "global"],
  ["PUT", "/api/preferences/session-max-context", "global"],
  ["PUT", "/api/preferences/memory-model", "global"],
  ["PUT", "/api/preferences/native-skills", "global"],
  ["PUT", "/api/preferences/time", "global"],
  ["POST", "/api/storage/clean/:id", "global"],
  ["POST", "/api/computer/erase/:id", "global"],
  ["POST", "/api/cli/:id/install", "global"],
  ["POST", "/api/version/update", "global"],
  ["POST", "/api/desktop/guide", "global"],
  ["POST", "/api/desktop/install", "global"],
  ["POST", "/api/installer", "global"],
  ["POST", "/api/workspace/import", "global"],
  ["DELETE", "/api/workspace/import", "global"],
  ["POST", "/api/workspace/bundle", "global"], // spec 023: a copy from another workspace (owner only)
  ["PATCH", "/api/team", "global"],
  ["POST", "/api/team/invitations", "global"],
  ["DELETE", "/api/team/invitations/:id", "global"],
  ["PATCH", "/api/team/members/:userId", "global"],
  ["DELETE", "/api/team/members/:userId", "global"],
  ["POST", "/api/team/members/:userId/code", "global"],
  ["PUT", "/api/team/projects/:id/members", "global"]
]

// The routes above that verify a device's signature themselves (their own signed text), so the guard doesn't ask
// for the generic headers on them.
export const SELF_SIGNED_ROUTES: ReadonlyArray<readonly [string, string]> = [
  ["POST", "/api/devices/:id/approve"],
  ["POST", "/api/devices/:id/pair"]
]

const compiled = (path: string) => new RegExp(`^${path.replace(/:[A-Za-z]+/g, "([^/]+)")}$`, "i") // "i": the router matches paths case-insensitively
const RULES = CAPABILITY_ROUTES.map(([method, path, capability]) => ({ method, path, re: compiled(path), capability }))
const SELF = SELF_SIGNED_ROUTES.map(([method, path]) => ({ method, re: compiled(path) }))

// The ONE path every access decision is made on (guard, open paths, admin list, capability rules, what a request names).
// It mirrors what the router does with the raw request target before it picks a handler (FindMyWay: strips an absolute
// form, cuts `?` `;` `#`, decodeURI, collapses `//`, trims one trailing `/`), so what the guard checks is what runs.
// Case is kept (ids are case-sensitive); every list below matches case-insensitively, as the router does. Reserved
// escapes (%2F, %3A, ...) stay as text so they can't add a segment. A target that can't be read the way the router reads
// it (bad escape, control character, `.` or `..` segment, no leading slash) is undefined: refuse it, never guess.
export function canonicalPath(target: string): string | undefined {
  let path = target
  if (path.charCodeAt(0) !== 47) path = path.replace(/^https?:\/\/.*?\//, "/")
  if (path.charCodeAt(0) !== 47) return undefined
  const cut = path.search(/[?;#]/)
  if (cut !== -1) path = path.slice(0, cut)
  try {
    path = decodeURI(path.replace(/%25/g, "%2525")) // %25 stays "%25" text, never decoded twice
  } catch {
    return undefined
  }
  for (let i = 0; i < path.length; i++) {
    const c = path.charCodeAt(i)
    if (c <= 0x1f || c === 0x7f) return undefined
  }
  path = path.replace(/\/{2,}/g, "/")
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1)
  return path.split("/").some((s) => s === "." || s === "..") ? undefined : path
}

// A path segment taken as an id, read the way the router reads a parameter (the reserved escapes it left as text).
export const decodeSegment = (segment: string) => {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

// The rule for a request, if one is listed.
export function ruleOf(method: string, path: string): { readonly path: string; readonly params: ReadonlyArray<string>; readonly capability: Rule[2] } | undefined {
  for (const r of RULES) {
    if (r.method !== method) continue
    const m = r.re.exec(path)
    if (m) return { path: r.path, params: m.slice(1), capability: r.capability }
  }
  return undefined
}

// What a request is. Reading is free; a change nobody classified counts as global.
export function capabilityOf(method: string, path: string, ctx: Context = {}): Capability {
  const rule = ruleOf(method, path)
  if (rule) return typeof rule.capability === "function" ? rule.capability(rule.params, ctx) : rule.capability
  return method === "GET" || method === "HEAD" || method === "OPTIONS" ? "read" : "global"
}

export const isSelfSigned = (method: string, path: string) => SELF.some((r) => r.method === method && r.re.test(path))

// ---------- the generic signature ----------

export const SIGNATURE_HEADERS = { signature: "x-zorel-signature", signedAt: "x-zorel-signed-at", nonce: "x-zorel-nonce" } as const

// The text a device signs for a request (ECDSA P-256 over SHA-256, raw r||s, base64url, as devices.ts verifies). One
// field per line, so no field can bleed into the next. `bodySha256`: base64url SHA-256 of the raw body ("" hashed when
// there's none); `path` with its query string, as sent.
export const signedRequestText = (r: { deviceId: string; method: string; path: string; bodySha256: string; signedAt: number; nonce: string }) =>
  ["zorel-request", r.deviceId, r.method.toUpperCase(), r.path, r.bodySha256, String(r.signedAt), r.nonce].join("\n")

// The methods that read and never change anything.
export const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"])

// The team's settings (FR-006): admins only. Reading: the activity log, the keys, an export. Changing: AI accounts,
// keys, connectors, the computer apps program, CLIs, storage, preferences, skills found on this server, channels,
// pausing everything, importing. Every session is one a device's key signed for in the last hour, so there's no
// separate "confirm it's you" step.
// The server machine itself (its processes, folders, desktop, spending) is for admins: a member sees the team's work.
const ADMIN_READ = ["/api/settings/meetings/account-browser", "/api/settings/meetings/openrouter-models", "/api/audit", "/api/keys", "/api/workspace/bundle", "/api/processes", "/api/folders", "/api/desktop", "/api/usage", "/api/storage", "/api/cli", "/api/terminals", "/api/version", "/api/whatsapp"]
const ADMIN_WRITE = ["/api/settings/meetings", "/api/agenda/google/client", "/api/installer", "/api/accounts", "/api/keys", "/api/desktop", "/api/cli/", "/api/version/", "/api/storage", "/api/preferences", "/api/skills/files", "/api/channels/", "/api/pause", "/api/workspace/", "/api/processes", "/api/computer/erase", "/api/whatsapp"]
export const under = (path: string, prefixes: ReadonlyArray<string>) => {
  const lower = path.toLowerCase()
  return prefixes.some((p) => lower === p || lower.startsWith(p.endsWith("/") ? p : `${p}/`))
}
// Connectors are not here: a member may add and manage their own, so the handlers decide per connector (connections.ts):
// the team's connectors are an admin's to change (`AdminsOnly`), a person's own are theirs alone.
// A chat's preview types a command into a shell of the server, as its terminals do: the same people.
// The whole database, everyone's private chats included: the server owner's alone, to take or to replace.
const OWNER_ONLY = ["/api/workspace/export", "/api/workspace/import"]
const PREVIEW = /^\/api\/chats\/[^/]+\/preview$/i
export function adminCheck(method: string, path: string, p: { role: string }): "admins_only" | "owners_only" | undefined {
  const write = !SAFE_METHODS.has(method)
  const admins = under(path, OWNER_ONLY) || (write ? under(path, ADMIN_WRITE) || PREVIEW.test(path) : under(path, ADMIN_READ))
  if (!admins) return undefined
  if (p.role === "member") return "admins_only"
  return p.role !== "owner" && under(path, OWNER_ONLY) ? "owners_only" : undefined
}

// The phone reads artifacts and never changes them (spec 044, W11): every write under these prefixes (trash, restore,
// versions, share, delete, upload, as-sheet, chats, public links, storage) is refused for a phone session, signed or not.
const PHONE_READ_ONLY = ["/api/artifacts", "/api/artifact-folders", "/api/artifact-links", "/api/artifact-storage"]
// The live socket is a GET upgrade that can write, so it is refused for any method.
export const phoneCheck = (method: string, path: string): "read_only_on_phone" | undefined =>
  (!SAFE_METHODS.has(method) && under(path, PHONE_READ_ONLY)) || under(path, ["/api/live"]) ? "read_only_on_phone" : undefined
