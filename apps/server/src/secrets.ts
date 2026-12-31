// Secrets (API keys, MCP server variables) live in the system keychain via Bun.secrets
// (Keychain on macOS, libsecret on Linux, Credential Manager on Windows), never in the database. A server without a
// keychain (spec 014) keeps them in a file vault instead: each value sealed with AES-256-GCM under a key only the
// server's user can read. Environment variables take precedence: whoever runs the server decides what applies.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"
import { join } from "node:path"
import { reasonOf } from "./lib/command"
import { registerSecret } from "./lib/observability"
import { Context, Effect, Layer } from "effect"
import { type Repository, Store } from "./db"
import { LOCAL_ACTOR } from "./access/access"
import { MEETING_ACCOUNT_KEY } from "./meetings/account"

const SERVICE = "dev.zorel.app"
const LEGACY_SERVICE = "dev.zero.app" // before the rename to Zorel: read once, copied to SERVICE
export const API_KEYS = ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY", "TELEGRAM_BOT_TOKEN"] as const // the last: the Telegram channel (telegram.ts)
export const ARTIFACTS_S3_KEY = "artifacts-s3-credentials" // the admin's S3 credentials for artifact storage (artifacts/storage.ts), one JSON value
export const googleKey = (personId: string) => `google-calendar:${personId}` // a person's Google tokens (google.ts)
export const GOOGLE_CLIENT_KEY = "google-client" // the Google client pasted in the app, one per Zorel
export const BROWSER_KEY = "browser-state-key" // the key the agents' saved browser logins are sealed with (browser.ts)

// Every name this workspace may have in the keychain. The ones made from an id are this data folder's alone; the others
// (`isShared`) are one per computer: another data folder of the same person reads the same entry.
const keptNames = Effect.fnUntraced(function* (store: Repository) {
  const servers = yield* store.unscopedMcpServers()
  const logins = yield* store.vaultIds()
  return [...API_KEYS, ...logins.map(vaultKey), BROWSER_KEY, MEETING_ACCOUNT_KEY, ARTIFACTS_S3_KEY, ...servers.map((s) => mcpEnvName(s.id)), ...servers.filter((s) => s.auth === "oauth").map((s) => oauthKey(s.id, LOCAL_ACTOR.id)), googleKey(LOCAL_ACTOR.id), GOOGLE_CLIENT_KEY]
})
export const isShared = (name: string) => !/^(vault|mcp|mcp-oauth):/.test(name)
/** What a reset takes out of the keychain (reset.ts): every name above and whatever was kept since the start. */
export const namesToForget = (store: Repository, secrets: SecretStore) => Effect.map(keptNames(store), (names) => [...new Set([...names, ...secrets.names()])])
/** Takes one entry out of the real keychain, the copy from before the rename too (it would be read again). Tests pass a fake in its place. */
export const forgetInKeychain = async (name: string) => {
  for (const service of [SERVICE, LEGACY_SERVICE]) await Bun.secrets.delete({ service, name })
}

export interface SecretStore {
  readonly get: (name: string) => string | undefined // synchronous: read from the cache loaded at startup
  readonly set: (name: string, value: string) => Effect.Effect<void> // empty deletes; runs to its end once started
  readonly fromEnv: (name: string) => boolean
  readonly names: () => ReadonlyArray<string> // what's kept now
}

export class Secrets extends Context.Service<Secrets, SecretStore>()("Secrets") {
  // Real keychain. Preloads the API keys and the variables of each registered MCP server.
  static layer = Layer.effect(
    Secrets,
    Effect.gen(function* () {
      const store = yield* Store
      const names = yield* keptNames(store)
      const cache = new Map<string, string>()
      const failed: string[] = []
      const read = (service: string, name: string) =>
        Effect.tryPromise(() => Bun.secrets.get({ service, name })).pipe(Effect.catch((e) => Effect.sync(() => void failed.push(reasonOf(e.cause)))))
      yield* Effect.forEach(
        names,
        Effect.fnUntraced(function* (name) {
          const now = yield* read(SERVICE, name)
          const value = now || (yield* read(LEGACY_SERVICE, name))
          if (!value) return
          cache.set(name, value)
          if (!now) yield* Effect.ignore(Effect.tryPromise(() => Bun.secrets.set({ service: SERVICE, name, value }))) // copied again next time
        }),
        { concurrency: "unbounded", discard: true }
      )
      // Said once: what it couldn't read looks the same as not set.
      if (failed.length) yield* Effect.logWarning(`the system keychain couldn't be read (${failed.length} tries)`, failed[0])
      return memoryStore(cache, (name, value) =>
        value
          ? Effect.promise(() => Bun.secrets.set({ service: SERVICE, name, value }))
          : // Not a failure: without a keychain there's nothing to take out, and removing a connector must still work.
            Effect.tryPromise(() => Bun.secrets.delete({ service: SERVICE, name })).pipe(Effect.catch((e) => Effect.logWarning("a secret couldn't be taken out of the system keychain", e.cause)))
      )
    })
  )

  static memory = (initial: Record<string, string> = {}) => Layer.succeed(Secrets, memoryStore(new Map(Object.entries(initial))))

  // The file vault (a server without a keychain): every value is in it, so nothing needs preloading.
  static file = (dataDir: string) => Layer.sync(Secrets, () => fileVault(dataDir))
}

// <dataDir>/vault.json holds { name: base64(iv | tag | ciphertext) }; <dataDir>/vault.key the 32-byte key (0600). The
// key and the vault are backed up together (docs/server.md); without the key the vault can't be read.
export function fileVault(dataDir: string): SecretStore {
  mkdirSync(dataDir, { recursive: true })
  const keyFile = join(dataDir, "vault.key")
  const vaultFile = join(dataDir, "vault.json")
  if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32), { mode: 0o600 })
  chmodSync(keyFile, 0o600)
  const key = readFileSync(keyFile)
  if (key.length !== 32) throw new Error(`${keyFile} isn't a vault key (32 bytes).`)
  const sealed: Record<string, string> = existsSync(vaultFile) ? JSON.parse(readFileSync(vaultFile, "utf8")) : {}
  const cache = new Map(Object.entries(sealed).map(([name, box]) => [name, unseal(key, Buffer.from(box, "base64"))]))
  return memoryStore(cache, (name, value) => Effect.sync(() => {
    if (value) sealed[name] = seal(key, value).toString("base64")
    else delete sealed[name]
    const tmp = `${vaultFile}.tmp`
    writeFileSync(tmp, JSON.stringify(sealed), { mode: 0o600 })
    renameSync(tmp, vaultFile) // never half-written
  }))
}
// AES-256-GCM: a 12-byte nonce, the 16-byte tag, then the text. Opening with another key (or a changed box) throws.
export const seal = (key: Buffer, value: string): Buffer => {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data])
}
export const unseal = (key: Buffer, raw: Buffer): string => {
  const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12))
  decipher.setAuthTag(raw.subarray(12, 28))
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8")
}

function memoryStore(cache: Map<string, string>, persist: (name: string, value: string) => Effect.Effect<unknown> = () => Effect.void): SecretStore {
  const env = (name: string) => process.env[name]?.trim() || undefined
  for (const v of cache.values()) registerSecret(v)
  for (const name of API_KEYS) registerSecret(env(name))
  return {
    get: (name) => env(name) ?? cache.get(name),
    fromEnv: (name) => !!env(name),
    names: () => [...cache.keys()],
    set: (name, value) =>
      Effect.suspend(() => {
        registerSecret(value)
        return persist(name, value)
      }).pipe(
        Effect.andThen(Effect.sync(() => void (value ? cache.set(name, value) : cache.delete(name)))),
        Effect.uninterruptible // a person who leaves the page can't leave it saved in one place and not the other
      )
  }
}

// The password of a vault item (spec 048).
export const vaultKey = (itemId: string) => `vault:${itemId}`
// An MCP server's variables (a key, a header), stored together as JSON. One set per person, like a sign-in: each
// connects with their own (the local person keeps the bare name).
export const mcpEnvName = (serverId: string, personId: string = LOCAL_ACTOR.id) => `mcp:${accountKey(serverId, personId)}`
// One person's account on a connector (spec 030, D12): each signs in with their own. The one local person keeps the
// bare server id, the name its tokens always had.
export const accountKey = (serverId: string, personId: string) => (personId === LOCAL_ACTOR.id ? serverId : `${serverId}@${personId}`)
// An OAuth connector's client registration and tokens (oauth.ts), one set per person.
export const oauthKey = (serverId: string, personId: string) => `mcp-oauth:${accountKey(serverId, personId)}`
// Everyone's sign-in on a connector: kept, it would go to the connector's next address.
export const forgetSignIns = (s: SecretStore, serverId: string) => {
  const own = oauthKey(serverId, LOCAL_ACTOR.id)
  return Effect.forEach(new Set([own, ...s.names().filter((n) => n.startsWith(`${own}@`))]), (n) => s.set(n, ""), { discard: true })
}
// Everyone's keys on a connector, for the same reason.
export const forgetKeys = (s: SecretStore, serverId: string) => {
  const own = mcpEnvName(serverId)
  return Effect.forEach(new Set([own, ...s.names().filter((n) => n.startsWith(`${own}@`))]), (n) => s.set(n, ""), { discard: true })
}
// All a removed connector had here.
export const forgetConnector = (s: SecretStore, serverId: string) => Effect.andThen(forgetKeys(s, serverId), forgetSignIns(s, serverId))
const parsed = (raw: string | undefined): Record<string, string> => {
  try {
    return JSON.parse(raw ?? "{}")
  } catch {
    return {}
  }
}
/** What this person connected with; none of their own: the connector's shared set (what it was created with before each person had theirs). */
export const mcpEnv = (s: SecretStore, serverId: string, personId: string = LOCAL_ACTOR.id): Record<string, string> => {
  const own = parsed(s.get(mcpEnvName(serverId, personId)))
  return Object.keys(own).length ? own : parsed(s.get(mcpEnvName(serverId)))
}
/** Did this person connect with their own variables (not the shared set)? */
export const hasOwnEnv = (s: SecretStore, serverId: string, personId: string): boolean => Object.keys(parsed(s.get(mcpEnvName(serverId, personId)))).length > 0
// Edit rule: the form sends a name with "" when the person keeps the stored value; a name with a value replaces it;
// a name left out is deleted. A "" for a name not stored has nothing to keep, so it is dropped.
export const mergeMcpEnv = (stored: Record<string, string>, incoming: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(incoming).flatMap(([name, value]) => (value !== "" ? [[name, value]] : name in stored ? [[name, stored[name]!]] : [])))
