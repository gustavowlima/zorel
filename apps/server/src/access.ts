// Who makes the request (D17 seam). Locally (desktop, local web) it's always the one owner: LocalOnly already blocks
// anyone else. In server mode (spec 014) ServerGuard resolves the signed-in person and their role for each request.
// A Reference with the local owner as its default, not a layer service: handlers read the request's own value (a
// service captured when the routes were built would always be the local owner).
import { Context, Layer } from "effect"

interface ActorInfo {
  readonly id: string
  readonly role: "owner" | "admin" | "member"
  readonly device?: boolean // a paired device's session: its approvals must be signed (devices.ts)
  readonly deviceKind?: "phone" | "computer" | undefined // what the device said it is (a phone signs more)
  readonly signed?: boolean // this request carried the device's valid signature (capabilities.ts)
}

export const LOCAL_ACTOR: ActorInfo = { id: "local", role: "owner" }

// Who the team is (spec 030), to check the people named for a channel. Locally only the one owner exists; on a team
// server ServerGuard provides the team's own directory.
export const People = Context.Reference<{ readonly exists: (personId: string) => boolean }>("People", {
  defaultValue: () => ({ exists: (personId: string) => personId === LOCAL_ACTOR.id })
})

export const Actor = Object.assign(Context.Reference<ActorInfo>("Actor", { defaultValue: () => LOCAL_ACTOR }), {
  local: Layer.empty // kept for the layers that named it: the default already is the local owner
})
