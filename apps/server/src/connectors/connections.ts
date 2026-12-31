// Whose a connector is, and who may do what with it. A connector is the team's (`ownerId` null: admins manage it, everyone may
// use it) or one person's (`ownerId` is theirs: they alone use and manage it; another person's request reads it as missing).
// Requests go through `Connections`, which takes the person from the request itself: there is nothing to forget to pass, and a
// request no guard gave a person to (`NO_ACTOR`) sees only the team's. Work that is not a person's request (the keychain
// preload, an export) names itself `unscoped…` in the store. A test (connections.arch.test.ts) keeps it that way.
import { AdminsOnly, type McpServer } from "@zorel/contracts"
import { Context, Effect, Layer } from "effect"
import { HttpApiError } from "effect/http-api"
import { Actor } from "#server/access/access"
import { Store } from "#server/db"
import { forgetConnector, mcpEnvName, oauthKey, Secrets } from "#server/secrets"

type Who = { readonly id: string; readonly role: "owner" | "admin" | "member" }
type Owned = Pick<McpServer, "ownerId">

/** The team's connector (nobody's in particular). */
export const isTeams = (s: Owned) => s.ownerId === null
/** May this person use it (its tools on a turn, its sign-in): the team's, or theirs. */
export const mayUse = (s: Owned, personId: string) => s.ownerId === null || s.ownerId === personId
/** May this person's own connector run a program: it starts as the server's user, outside any sandbox, so only an admin's may. An address may be anyone's. */
export const mayRun = (url: string, role: Who["role"] | undefined) => url !== "" || role === "owner" || role === "admin"
/** May this person change or remove it: an admin the team's, only its person their own (an admin does not manage another person's). */
export const mayManage = (s: Owned, who: Who) => (s.ownerId === null ? who.role !== "member" : s.ownerId === who.id)

export interface ConnectionsService {
  /** What the requesting person may use: the team's and their own. */
  readonly list: Effect.Effect<ReadonlyArray<McpServer>>
  /** One of those; another person's reads as missing (404), never as forbidden: it does not say that it exists. */
  readonly get: (id: string) => Effect.Effect<McpServer, HttpApiError.NotFound>
  /** One the requesting person may change: missing when it is not theirs to see, `AdminsOnly` when it is the team's and they are a member. */
  readonly getManaged: (id: string) => Effect.Effect<McpServer, HttpApiError.NotFound | AdminsOnly>
  /** Who a new connector belongs to: the person's own when `personal`, else the team's (admins only). */
  readonly ownerFor: (personal: boolean) => Effect.Effect<string | null, AdminsOnly>
}

export class Connections extends Context.Service<Connections, ConnectionsService>()("Connections") {
  static readonly layer = Layer.effect(
    Connections,
    Effect.gen(function* () {
      const store = yield* Store
      const get = Effect.fn("Connections.get")(function* (id: string) {
        const me = yield* Actor
        const server = yield* store.mcpServerOf(id, me.id)
        return server ?? (yield* new HttpApiError.NotFound())
      })
      return Connections.of({
        list: Effect.flatMap(Actor, (me) => store.mcpServersOf(me.id)),
        get,
        getManaged: Effect.fn("Connections.getManaged")(function* (id: string) {
          const me = yield* Actor
          const server = yield* get(id)
          return mayManage(server, me) ? server : yield* new AdminsOnly()
        }),
        ownerFor: Effect.fn("Connections.ownerFor")(function* (personal: boolean) {
          const me = yield* Actor
          if (personal) return me.id
          return me.role === "member" ? yield* new AdminsOnly() : null
        })
      })
    })
  )
}

/**
 * How a connector reaches a turn. The team's always, and anyone's own in a private chat, as usual. In a shared channel the
 * answer and the steps are every member's to read, so a person's own connector (a) is never offered to a turn no person
 * asked (a routine, a watch: it would speak for the channel's owner), and (b) when its person asks, waits for their OK on
 * every call, with no "Always allow": nothing of it reaches the channel without that person saying so.
 */
export const reach = (s: Owned, chat: { readonly visibility: "private" | "shared" }, byPerson: boolean): "open" | "ask" | "hidden" =>
  s.ownerId === null || chat.visibility === "private" ? "open" : byPerson ? "ask" : "hidden"

/**
 * A person leaves the team: their own connectors go with their keys and sign-ins, and their sign-in on each of the team's
 * connectors is forgotten (the team's connector itself stays). Their other sessions are already gone (team-routes.ts).
 */
export const revokeOf = Effect.fn("Connections.revokeOf")(function* (personId: string) {
  const store = yield* Store
  const secrets = yield* Secrets
  const own = yield* store.removeMcpServersOf(personId)
  yield* Effect.forEach(own, (id) => forgetConnector(secrets, id), { discard: true })
  const rest = yield* store.unscopedMcpServers()
  yield* Effect.forEach(rest, (s) => Effect.all([secrets.set(oauthKey(s.id, personId), ""), secrets.set(mcpEnvName(s.id, personId), "")]), { discard: true })
})
