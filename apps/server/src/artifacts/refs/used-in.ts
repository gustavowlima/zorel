// Backlinks of an artifact (spec 044 embedded references): the artifacts that embed it, only the ones the viewer may read, and
// only when the viewer may read the source itself (otherwise not-found, like any read of it).
import type { ArtifactNotFound } from "@zorel/contracts/artifacts"
import type { UsedIn } from "@zorel/contracts/refs"
import { Effect } from "effect"
import type { Repository } from "../../db.ts"
import type { ArtifactReaderShape, Principal } from "../service.ts"

export const makeUsedIn = (reader: Pick<ArtifactReaderShape, "get">, store: Pick<Repository, "artifactRefsTo">) =>
  (who: Principal, id: string): Effect.Effect<UsedIn[], ArtifactNotFound> =>
    Effect.gen(function* () {
      yield* reader.get(who, id)
      const from = [...new Set((yield* store.artifactRefsTo(id)).map((r) => r.fromArtifact))].filter((f) => f !== id)
      const seen = yield* Effect.forEach(from, (f) => Effect.option(reader.get(who, f)), { concurrency: 8 })
      return seen.flatMap((m) => (m._tag === "Some" && m.value.trashedAt === null ? [{ artifact: m.value.id, title: m.value.title, kind: m.value.kind }] : []))
    })
