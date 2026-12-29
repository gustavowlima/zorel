// The rows named in a share (an artifact's or a folder's) must exist, and one subject appears once. An agent's row never opens
// something to anyone else: it only matters where that agent already reaches it (access.ts, levels.ts).
import { ArtifactAccessInvalid, type ArtifactShare } from "@zorel/contracts/artifacts"
import { Effect } from "effect"
import { People } from "#server/access/access"
import type { Deps } from "./deps"

export const validShareRows = (d: Deps, share: ArtifactShare) =>
  Effect.gen(function* () {
    const people = yield* People
    const seen = new Set<string>()
    for (const r of share.rows) {
      const key = `${r.subject}:${r.id}`
      const exists = r.subject === "person" ? people.exists(r.id) : (yield* d.store.agent(r.id)) !== undefined
      if (seen.has(key) || !exists) return yield* Effect.fail(new ArtifactAccessInvalid({ message: seen.has(key) ? "a person or agent appears twice" : "someone named here does not exist" }))
      seen.add(key)
    }
    return share.rows
  })
