// Which folders a principal sees and may use (spec 044, "Folders"). A person sees a folder they reach (their own access or an
// ancestor's) and every folder that holds an artifact they can read, with the ancestors of those so the way down can be walked.
// One seen only because of something inside it is "restricted": its name shows, its other contents do not. Also the widening check
// of a move: who would read more afterwards.
import type { AccessGain } from "@zorel/contracts/artifact-folders"
import type { AccessLevel } from "@zorel/contracts/artifacts"
import { Effect } from "effect"
import { atLeast } from "./access.ts"
import type { Deps } from "./deps.ts"
import type { FolderRow } from "./folders-repo.ts"
import { type FolderFacts, folderLevel, gainsOf, grantsOf, ownGrants } from "./folder-grants.ts"
import { visibleIds } from "./folder-tree.ts"
import { levelFor } from "./levels.ts"
import type { ArtifactRow } from "./repo.ts"
import type { Principal } from "./service.ts"

export interface Seen extends FolderFacts {
  readonly all: ReadonlyArray<FolderRow>
  readonly visible: ReadonlySet<string>
  /** What the principal reaches in each visible folder ("none": restricted). */
  readonly access: ReadonlyMap<string, AccessLevel>
}

export const foldersSeenBy = (d: Deps, who: Principal): Effect.Effect<Seen> =>
  Effect.gen(function* () {
    const [all, shares] = yield* Effect.all([d.store.allFolders(), d.store.allFolderShares()])
    if (all.length === 0) return { all, shares, visible: new Set<string>(), access: new Map<string, AccessLevel>() }
    const facts = { all, shares }
    const access = new Map(all.map((f) => [f.id, folderLevel(facts, f.id, who, true)] as const))
    // ponytail: reads every filed artifact and checks each; an index of readable folders per person if a server holds tens of thousands.
    const rows = yield* d.store.artifactsInFolders()
    const sharesOf = yield* d.store.artifactSharesOf(rows.map((r) => r.id))
    const holders = new Set<string>([...access].filter(([, level]) => level !== "none").map(([id]) => id))
    for (const row of rows) {
      if (holders.has(row.folderId!)) continue
      const entries = (sharesOf.get(row.id) ?? []).map((s) => ({ subject: s.subject, subjectId: s.subjectId, level: s.level }))
      if ((yield* levelFor(d, row, entries, who)) !== "none") holders.add(row.folderId!)
    }
    return { all, shares, visible: visibleIds(all, null, holders), access }
  })

/** A folder this principal may put things in (create inside, move into): they edit it, so a restricted one never qualifies. */
export const mayFileIn = (seen: Seen, id: string) => seen.visible.has(id) && atLeast(seen.access.get(id) ?? "none", "edit")

/**
 * Who would read (or edit) more after `moving` goes under `destId`: the destination chain's grants above what it already gives
 * through its own sharing and its current place. Empty means nothing widens.
 */
export const wideningOf = (
  d: Deps,
  seen: FolderFacts,
  moving: { readonly kind: "artifact"; readonly row: ArtifactRow } | { readonly kind: "folder"; readonly id: string },
  destId: string | null
): Effect.Effect<AccessGain[]> =>
  Effect.gen(function* () {
    const dest = grantsOf(seen, destId)
    if (dest.length === 0) return []
    if (moving.kind === "artifact") {
      const { row } = moving
      const rows = yield* d.store.artifactShares(row.id)
      return gainsOf(dest, [...ownGrants(row, rows), ...grantsOf(seen, row.folderId)])
    }
    const node = seen.all.find((f) => f.id === moving.id)
    if (!node) return []
    const rows = seen.shares.filter((s) => s.folderId === node.id)
    return gainsOf(dest, [...ownGrants({ ownerId: node.createdBy, workspaceLevel: node.workspaceLevel, agentsLevel: node.agentsLevel }, rows), ...grantsOf(seen, node.parentId)])
  })
