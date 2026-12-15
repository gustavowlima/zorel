// Resolves references to what a viewer may see (spec 044 embedded references). One batch, order preserved; one reference's
// failure never fails the others. `denied` carries nothing but the reference itself: no title, kind, version or preview.
import { type ArtifactRef, MAX_RESOLVE, previewPath, type ResolvedRef } from "@zorel/contracts/refs"
import { Effect } from "effect"
import type { Principal } from "../service.ts"
import type { Previews } from "./preview.ts"
import { DEFAULT_W } from "./render.ts"

/**
 * Only to tell a source the viewer may not read (denied) from one that is not there (not_found). A trashed source the viewer
 * may not read is a plain not_found: nothing says it exists.
 */
export interface Existence { readonly isLive: (id: string) => Effect.Effect<boolean> }

export const makeResolver = (previews: Previews, source: Existence) => {
  const one = (who: Principal, ref: ArtifactRef): Effect.Effect<ResolvedRef> =>
    // ponytail: any origin is foreign until the remote transport exists; no I/O for it.
    ref.origin !== undefined
      ? Effect.succeed({ ref, state: "unsupported_origin" })
      : previews.show(who, ref.artifact, { target: ref.target, w: DEFAULT_W, v: ref.v }).pipe(
          Effect.map(({ meta, version, etag, image }): ResolvedRef => ({
            ref, state: "ok", title: meta.title, kind: meta.kind, version, etag, updatedAt: meta.updatedAt,
            preview: { url: previewPath(ref.artifact, ref.target, DEFAULT_W, ref.v), w: image.w, h: image.h }
          })),
          Effect.catchTag("PreviewGone", (gone): Effect.Effect<ResolvedRef> =>
            gone.why === "unreadable"
              ? Effect.map(source.isLive(ref.artifact), (there): ResolvedRef => (there ? { ref, state: "denied" } : { ref, state: "not_found" }))
              : Effect.succeed(gone.why === "trashed" ? { ref, state: "not_found", inTrash: true } : { ref, state: "not_found" })
          ),
          // A defect while resolving one reference is that reference's state, not the batch's.
          Effect.catchCause((cause) => Effect.logWarning(`resolve of ${ref.artifact} failed: ${String(cause)}`).pipe(Effect.as<ResolvedRef>({ ref, state: "unreachable" })))
        )

  return {
    /** The first MAX_RESOLVE references, each answered at its position. */
    resolve: (who: Principal, refs: ReadonlyArray<ArtifactRef>): Effect.Effect<ResolvedRef[]> =>
      Effect.forEach(refs.slice(0, MAX_RESOLVE), (ref) => one(who, ref), { concurrency: 8 })
  }
}
export type Resolver = ReturnType<typeof makeResolver>
