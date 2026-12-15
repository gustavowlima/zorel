// The references service of artifacts (spec 044 embedded references): resolve a batch, draw a preview, list where something is
// used. All three decide access through ArtifactReader, the one door the artifact routes use.
import type { ArtifactNotFound } from "@zorel/contracts/artifacts"
import type { ArtifactRef, ResolvedRef, UsedIn } from "@zorel/contracts/refs"
import { Context, Effect, Layer } from "effect"
import { Store } from "../../db.ts"
import { ArtifactReader, type Principal } from "../service.ts"
import { makePreviews, type Previews } from "./preview.ts"
import { makeResolver } from "./resolver.ts"
import { makeUsedIn } from "./used-in.ts"

export interface RefResolverShape {
  /** A batch (at most MAX_RESOLVE), order preserved; a reference that cannot be resolved is a state, never a failure. */
  resolve(who: Principal, refs: ReadonlyArray<ArtifactRef>): Effect.Effect<ResolvedRef[]>
  preview: Previews["show"]
  usedIn(who: Principal, id: string): Effect.Effect<UsedIn[], ArtifactNotFound>
}

export class RefResolver extends Context.Service<RefResolver, RefResolverShape>()("RefResolver") {}

export const RefResolverLive = Layer.effect(
  RefResolver,
  Effect.gen(function* () {
    const reader = yield* ArtifactReader
    const store = yield* Store
    const previews = makePreviews(reader)
    const resolver = makeResolver(previews, { isLive: (id) => Effect.map(store.artifact(id), (row) => row !== undefined && row.trashedAt === null) })
    return { resolve: resolver.resolve, preview: previews.show, usedIn: makeUsedIn(reader, store) }
  })
)
