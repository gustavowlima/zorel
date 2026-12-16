// The vault (spec 048): a person's site logins. The rows are in the database, the passwords only in Secrets. A password
// leaves from one place, `openItem`, and goes only into the page (browser-tools.ts fillLogin).
import { Api, loginOrigin, type VaultBlock, type VaultItem } from "@zorel/contracts"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { Actor, LOCAL_ACTOR } from "./access.ts"
import { Actions, Audit, changed } from "./audit.ts"
import { BrowserService, profileOf } from "./browser.ts"
import { type Repository, Store } from "./db.ts"
import { bwrapPath } from "./engines/bwrap.ts"
import { canSandbox } from "./engines/claude-sdk.ts"
import { splitModel } from "./engines.ts"
import { registerSecret } from "./observability.ts"
import type { VaultRow } from "./repo/vault.ts"
import { notFound } from "./route-helpers.ts"
import { type SecretStore, Secrets, vaultKey } from "./secrets.ts"
import { effectiveAccess } from "./team.ts"

export const viewOf = (secrets: SecretStore, { ownerId: _, ...row }: VaultRow): VaultItem => ({ ...row, hasPassword: !!secrets.get(vaultKey(row.id)) })

const CLOSED: Record<VaultBlock["why"], string> = {
  sandbox: "this server can't run agents in a sandbox",
  full: "an agent on this server has full access",
  codex: "an agent on this server uses Codex, which can't be fenced here"
}

/**
 * On a server the passwords are in a file with its key beside it (secrets.ts), which every agent's process could open:
 * the vault works only while each one is kept from the data folder. A desktop has the system keychain.
 */
export const vaultBlock = (store: Repository, server = process.env.ZOREL_SERVER === "1", confined = canSandbox(), fenced = !!bwrapPath()) =>
  Effect.gen(function* () {
    if (!server) return undefined
    if (!confined) return { why: "sandbox", agentIds: [] } satisfies VaultBlock
    const team = (yield* store.agents()).filter((a) => a.archivedAt === null)
    const full = team.filter((a) => effectiveAccess(a) === "full")
    if (full.length) return { why: "full", agentIds: full.map((a) => a.id) } satisfies VaultBlock
    if (fenced) return undefined
    // Any agent may answer with a model a chat is pinned to.
    const pinned = new Set((yield* store.chats()).filter((c) => c.modelPinned && isCodex(c.model)).flatMap((c) => c.agentIds))
    const codex = team.filter((a) => pinned.has(a.id) || [a.model, ...a.failover.map((f) => f.model)].some(isCodex))
    return codex.length ? ({ why: "codex", agentIds: codex.map((a) => a.id) } satisfies VaultBlock) : undefined
  })
const isCodex = (model: string) => splitModel(model).provider === "codex-cli"

/** Who is asking for an item: the turn's agent, for the person it works for. */
export interface VaultAsk {
  readonly agentId: string | undefined
  readonly person: string
  readonly chatId: string
  readonly turn: { readonly automatic: boolean; readonly outside: boolean; readonly createdAt: number }
  readonly profile: string // the browser context the turn works in
}

/**
 * Why this turn may not use the person's logins at all, in words for the model; undefined when it may. Other people in
 * the chat could steer the agent, and a browser shared by a project would stay signed in for all of them.
 */
export const vaultClosed = (store: Repository, ask: VaultAsk) =>
  Effect.gen(function* () {
    if (!ask.agentId) return "Only an agent can use the vault."
    const block = yield* vaultBlock(store)
    if (block) return `Saved logins are off: ${CLOSED[block.why]}. An admin can change that; tell the user.`
    const chat = yield* store.chatAccess(ask.chatId)
    const own = chat && chat.visibility !== "shared" && (chat.ownerId === ask.person || (chat.ownerId === null && !chat.projectId && ask.person === LOCAL_ACTOR.id))
    if (!own) return "Saved logins work only in a chat that nobody but their owner can see."
    if (ask.profile !== profileOf(ask.agentId, ask.person)) return "Saved logins don't work in a browser shared by a project."
    return undefined
  })

/** Whether the person is there: they asked, not a routine or text from outside. */
const attended = (store: Repository, ask: VaultAsk) => (ask.turn.automatic || ask.turn.outside ? Effect.succeed(false) : store.askedBy(ask.chatId, ask.person, ask.turn.createdAt))

/** The items this turn may use. Read again on every call: a person may take an agent off while it works. */
export const usableItems = (store: Repository, ask: VaultAsk) =>
  Effect.gen(function* () {
    if (yield* vaultClosed(store, ask)) return []
    const here = yield* attended(store, ask)
    return (yield* store.vaultItems(ask.person)).filter((i) => i.agentIds.includes(ask.agentId!) && (here || i.unattended))
  })

/** The password of an item, for the page. From here on it is hidden from logs and from what the agent reads, also as an address or JSON would write it. */
export function openItem(secrets: SecretStore, id: string): string | undefined {
  const password = secrets.get(vaultKey(id))
  if (password) for (const form of [password, encodeURIComponent(password), new URLSearchParams({ p: password }).toString().slice(2), JSON.stringify(password).slice(1, -1)]) registerSecret(form)
  return password
}

const USES = { "vault.used": true, "vault.refused": false } as const

// Every item is its owner's alone: anyone else gets "not found".
export const VaultRoutes = HttpApiBuilder.group(Api, "vault", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    const secrets = yield* Secrets
    const audit = yield* Audit
    const browsers = yield* BrowserService
    const mine = (id: string) =>
      Effect.gen(function* () {
        const item = yield* store.vaultItem(id)
        return item && item.ownerId === (yield* Actor).id ? item : yield* notFound()
      })
    const actor = Effect.map(Actor, (me) => ({ type: "user" as const, id: me.id }))
    // No new password goes into a file an agent could read.
    const open = Effect.flatMap(vaultBlock(store), (block) => (block ? Effect.fail(new HttpApiError.Conflict()) : Effect.void))
    const FIELDS = ["name", "origin", "username", "agentIds", "unattended"]
    return h
      .handle("list", () => Effect.flatMap(Actor, (me) => Effect.map(store.vaultItems(me.id), (rows) => rows.map((r) => viewOf(secrets, r)))))
      .handle("status", () => Effect.map(vaultBlock(store), (block) => ({ block: block ?? null })))
      .handle("create", ({ payload: { site, password, ...fields } }) =>
        Effect.gen(function* () {
          yield* open
          const origin = loginOrigin(site)
          if (!origin) return yield* new HttpApiError.BadRequest()
          const id = crypto.randomUUID()
          yield* Effect.promise(() => secrets.set(vaultKey(id), password)) // first: a row never promises a password that wasn't kept
          const item = yield* store.addVaultItem({ id, ownerId: (yield* Actor).id, origin, ...fields })
          yield* audit.record(Actions.vaultCreated, { target: item, actor: yield* actor, after: { origin, agentIds: item.agentIds } })
          return viewOf(secrets, item)
        })
      )
      .handle("update", ({ params, payload: { site, password, ...fields } }) =>
        Effect.gen(function* () {
          const before = yield* mine(params.id)
          if (password !== undefined) yield* open
          const origin = site === undefined ? before.origin : loginOrigin(site)
          if (!origin || (origin !== before.origin && password === undefined)) return yield* new HttpApiError.BadRequest()
          if (password !== undefined) yield* Effect.promise(() => secrets.set(vaultKey(before.id), password))
          const after = (yield* store.updateVaultItem(before.id, { ...fields, origin })) ?? (yield* notFound())
          yield* audit.record(Actions.vaultChanged, { target: after, actor: yield* actor, ...changed(before, after, FIELDS), ...(password !== undefined && { reason: "password replaced" }) })
          return viewOf(secrets, after)
        })
      )
      .handle("remove", ({ params }) =>
        Effect.gen(function* () {
          const item = yield* mine(params.id)
          yield* Effect.promise(() => secrets.set(vaultKey(item.id), ""))
          yield* store.removeVaultItem(item.id)
          yield* audit.record(Actions.vaultDeleted, { target: item, actor: yield* actor })
        })
      )
      .handle("uses", ({ params }) =>
        Effect.gen(function* () {
          const item = yield* mine(params.id)
          return (yield* store.vaultUses(item.id, Object.keys(USES))).map((e) => ({ at: e.at, agentId: e.actorId, ok: USES[e.action as keyof typeof USES], reason: e.reason }))
        })
      )
      .handle("signOut", ({ params, payload }) =>
        Effect.gen(function* () {
          const item = yield* mine(params.id)
          yield* Effect.promise(() => browsers.forgetSite(profileOf(payload.agentId, item.ownerId), item.origin))
          yield* audit.record(Actions.vaultSignedOut, { target: item, actor: yield* actor, after: { agentId: payload.agentId } })
        })
      )
  })
)
