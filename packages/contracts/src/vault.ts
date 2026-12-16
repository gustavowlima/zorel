// The vault (spec 048): a person's site logins, and which of their agents may sign in with each. A password only comes
// in: nothing here carries one back.
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiError, HttpApiGroup } from "effect/http-api"
import { Id, Millis, Name, Short } from "./entities.ts"

/** Shorter ones can't be hidden from a page's text without hiding common words too. */
export const VAULT_PASSWORD_MIN = 6

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"])
/** The exact address a login is for, from what the person typed ("github.com", a whole link). Only https, except this computer's own. */
export function loginOrigin(site: string): string | undefined {
  const text = site.trim()
  const url = URL.parse(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`)
  if (!url?.hostname || url.username || url.password) return undefined
  return url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK.has(url.hostname)) ? url.origin : undefined
}

export const VaultItem = Schema.Struct({
  id: Id,
  name: Schema.String,
  origin: Schema.String, // the exact address the password may be typed at: scheme, host and port
  username: Schema.String,
  agentIds: Schema.Array(Id), // who may sign in with it; none to begin with
  unattended: Schema.Boolean, // also when no person asked: routines, webhooks
  hasPassword: Schema.Boolean, // false after moving to another computer: passwords stay behind
  createdAt: Millis,
  updatedAt: Millis
}).annotate({ identifier: "VaultItem" })
export type VaultItem = typeof VaultItem.Type

/** One time an agent used an item, or was refused. */
export const VaultUse = Schema.Struct({ at: Millis, agentId: Schema.NullOr(Id), ok: Schema.Boolean, reason: Schema.NullOr(Schema.String) }).annotate({ identifier: "VaultUse" })
export type VaultUse = typeof VaultUse.Type

/**
 * Why this server keeps the vault closed, and the agents behind it (none for "sandbox"): an agent could read the file
 * the passwords are in. "full": it has full access; "codex": its AI runs where Zorel can't fence it; "sandbox": the
 * server can't confine any agent.
 */
export const VaultBlock = Schema.Struct({ why: Schema.Literals(["sandbox", "full", "codex"]), agentIds: Schema.Array(Id) }).annotate({ identifier: "VaultBlock" })
export type VaultBlock = typeof VaultBlock.Type

const Password = Schema.String.check(Schema.isMinLength(VAULT_PASSWORD_MIN), Schema.isMaxLength(500))
const Username = Schema.String.check(Schema.isTrimmed(), Schema.isMaxLength(200))
const AgentIds = Schema.Array(Id).check(Schema.isMaxLength(100))
export const NewVaultItem = Schema.Struct({ name: Name, site: Short(500), username: Username, password: Password, agentIds: AgentIds, unattended: Schema.Boolean }).annotate({ identifier: "NewVaultItem" })
export type NewVaultItem = typeof NewVaultItem.Type
/** A new site needs the password again: a stored one is never sent to an address it wasn't saved for. */
export const VaultItemPatch = Schema.Struct({
  name: Schema.optional(Name),
  site: Schema.optional(Short(500)),
  username: Schema.optional(Username),
  password: Schema.optional(Password),
  agentIds: Schema.optional(AgentIds),
  unattended: Schema.optional(Schema.Boolean)
}).annotate({ identifier: "VaultItemPatch" })
export type VaultItemPatch = typeof VaultItemPatch.Type

const params = { id: Id }
export const VaultGroup = HttpApiGroup.make("vault")
  .add(HttpApiEndpoint.get("list", "/api/vault", { success: Schema.Array(VaultItem) }))
  .add(HttpApiEndpoint.get("status", "/api/vault/status", { success: Schema.Struct({ block: Schema.NullOr(VaultBlock) }) }))
  .add(HttpApiEndpoint.post("create", "/api/vault", { payload: NewVaultItem, success: VaultItem, error: [HttpApiError.BadRequest, HttpApiError.Conflict] }))
  .add(HttpApiEndpoint.patch("update", "/api/vault/:id", { params, payload: VaultItemPatch, success: VaultItem, error: [HttpApiError.NotFound, HttpApiError.BadRequest, HttpApiError.Conflict] }))
  .add(HttpApiEndpoint.delete("remove", "/api/vault/:id", { params, error: HttpApiError.NotFound }))
  .add(HttpApiEndpoint.get("uses", "/api/vault/:id/uses", { params, success: Schema.Array(VaultUse), error: HttpApiError.NotFound }))
  // Signs an agent's browser out of the item's site (taking it off the list doesn't).
  .add(HttpApiEndpoint.post("signOut", "/api/vault/:id/sign-out", { params, payload: Schema.Struct({ agentId: Id }), error: HttpApiError.NotFound }))
