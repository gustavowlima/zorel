// The item count of each folder card (spec 044, "Folders"): direct children (artifacts and subfolders) the caller can read. One query
// path: every filed artifact is read once and checked through `levelFor` (the single gate), then counted by folder, so the cost does
// not grow with the number of folders (no N+1). A restricted folder (seen only because of something inside it) gets no count.
import { Effect } from "effect"
import type { Deps } from "./deps.ts"
import type { Seen } from "./folder-access.ts"
import { levelFor } from "./levels.ts"
import type { Principal } from "./service.ts"

export const countsFor = (d: Deps, who: Principal, seen: Seen): Effect.Effect<Map<string, number>> =>
  Effect.gen(function* () {
    const open = [...seen.visible].filter((id) => (seen.access.get(id) ?? "none") !== "none")
    const counts = new Map<string, number>(open.map((id) => [id, 0]))
    for (const f of seen.all) if (f.parentId !== null && seen.visible.has(f.id) && counts.has(f.parentId)) counts.set(f.parentId, counts.get(f.parentId)! + 1)
    const rows = (yield* d.store.artifactsInFolders()).filter((r) => counts.has(r.folderId!))
    const shares = yield* d.store.artifactSharesOf(rows.map((r) => r.id))
    // ponytail: one levelFor per filed artifact; fold into one folder-chain pass if a server holds tens of thousands.
    for (const r of rows) {
      const entries = (shares.get(r.id) ?? []).map((s) => ({ subject: s.subject, subjectId: s.subjectId, level: s.level }))
      if ((yield* levelFor(d, r, entries, who)) !== "none") counts.set(r.folderId!, counts.get(r.folderId!)! + 1)
    }
    return counts
  })
