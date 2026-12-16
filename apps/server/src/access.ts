// Who makes the request (D17 seam). Locally (desktop, local web) it's the one owner: LocalOnly (http/guard.ts) checks the
// per-launch secret and provides LOCAL_ACTOR for the request. In server mode (spec 014) the guard resolves the signed-in
// person and their role for each request. A Reference whose default is NO principal, not the owner: a route that no
// guard provided a person for (a path the guard missed, a new middleware) acts as nobody, never as the owner (security
// audit 2026-12-07, finding 1). Handlers read the request's own value (a service captured when the routes were built
// would be one value for every request).
import { AdminsOnly } from "@zorel/contracts"
import { Context, Effect, Layer, Option } from "effect"
import type { HttpServerRequest } from "effect/http"

interface ActorInfo {
  readonly id: string
  readonly role: "owner" | "admin" | "member"
  readonly device?: boolean // a paired device's session: its approvals must be signed (devices.ts)
  readonly deviceKind?: "phone" | "computer" | undefined // what the device said it is (a phone signs more)
  readonly signed?: boolean // this request carried the device's valid signature (capabilities.ts)
}

/** Full access reaches everything on the machine, other people's included: only an owner or admin gives it. `had`: the agent has it already. */
export const mayGiveFull = (full: boolean, had = false) =>
  Effect.flatMap(Actor, (me) => (full && !had && me.role === "member" ? Effect.fail(new AdminsOnly()) : Effect.void))

export const LOCAL_ACTOR: ActorInfo = { id: "local", role: "owner" }
// Nobody: the lowest role and an id no person has, so it owns nothing and sees no private chat or project.
export const NO_ACTOR: ActorInfo = { id: "nobody", role: "member" }

// Who the team is (spec 030), to check the people named for a channel. Locally only the one owner exists; on a team
// server ServerGuard provides the team's own directory.
// `role` is the person's role, for the places that must know what someone else could open (a mention): absent, they count as a member.
export const People = Context.Reference<{ readonly exists: (personId: string) => boolean; readonly role?: (personId: string) => ActorInfo["role"] | undefined; readonly name?: (personId: string) => string | undefined }>("People", {
  defaultValue: () => ({ exists: (personId: string) => personId === LOCAL_ACTOR.id, role: (personId: string) => (personId === LOCAL_ACTOR.id ? LOCAL_ACTOR.role : undefined) })
})

export const Actor = Object.assign(Context.Reference<ActorInfo>("Actor", { defaultValue: () => NO_ACTOR }), {
  local: Layer.empty // kept for the layers that named it; it provides nothing: the guard gives each request its actor
})

// The address a request comes from, for the limits on routes without a person (the public link). Server mode's guard
// provides the reverse-proxy-aware one (devices.ts peerOf: the forwarded address only from a proxy the operator named);
// without it, the socket's peer.
export const Peer = Context.Reference<(req: HttpServerRequest.HttpServerRequest) => string>("Peer", {
  defaultValue: () => (req) => Option.getOrElse(req.peerAddress, () => "unknown")
})
