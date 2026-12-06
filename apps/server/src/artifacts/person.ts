// Who asks a route, from the request's own Actor (the guard resolved it); locally the one owner.
import { Effect } from "effect"
import { Actor } from "../access.ts"
import type { Principal } from "./service.ts"

export const personOf = Effect.map(Actor, (a): Principal => ({ type: "person", id: a.id, role: a.role }))
