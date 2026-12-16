// The vault (spec 048): the person's saved logins. A password only goes in; no answer carries one.
import { type NewVaultItem, VAULT_PASSWORD_MIN, VaultBlock, VaultItem, type VaultItemPatch, VaultUse } from "@zorel/contracts"
import { Schema } from "effect"
import type { Client } from "../client.ts"

const Nothing = Schema.Unknown
const at = (id: string, tail = "") => `/api/vault/${encodeURIComponent(id)}${tail}`

export const vaultApi = (client: Client) => ({
  /** The shortest password kept. */
  passwordMin: VAULT_PASSWORD_MIN,
  list: () => client.get("/api/vault", Schema.Array(VaultItem)),
  /** Why this server keeps the vault closed; null when it is open. */
  block: () => client.get("/api/vault/status", Schema.Struct({ block: Schema.NullOr(VaultBlock) })).then((r) => r.block),
  add: (item: NewVaultItem) => client.post("/api/vault", item, VaultItem),
  change: (id: string, patch: VaultItemPatch) => client.patch(at(id), patch, VaultItem),
  remove: (id: string) => client.remove(at(id)),
  /** The last times agents used it, newest first. */
  uses: (id: string) => client.get(at(id, "/uses"), Schema.Array(VaultUse)),
  /** Signs an agent's browser out of the item's site. */
  signOut: (id: string, agentId: string) => client.post(at(id, "/sign-out"), { agentId }, Nothing).then(() => undefined)
})
