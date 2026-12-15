// Folders (spec 044, "Folders"): the tree an artifact is filed in. Organisational only: a folder carries no access, so
// ArtifactService stays the one gate of every artifact. A person sees a folder they made, or one that (transitively) holds an
// artifact they can read; only its creator or an admin renames, moves or deletes it. "Not allowed" answers "not found".
// Names and depth are checked and written one request at a time (one process, one lock).
import { type ArtifactFolder, FolderCycle, FolderDepthExceeded, FolderNameTaken, FolderNotFound, FolderWidens, MAX_FOLDER_DEPTH } from "@zorel/contracts/artifact-folders"
import { type ArtifactAccessInvalid, type ArtifactShare, ArtifactSharingForbidden } from "@zorel/contracts/artifacts"
import { Context, Effect, Layer, PubSub, Semaphore } from "effect"
import { changes } from "../changes.ts"
import { artifactDeps } from "./artifact-service.ts"
import type { AccessLevel } from "@zorel/contracts/artifacts"
import type { Deps } from "./deps.ts"
import { fitsDepth, type FolderNode, freeName, nameKey, nameTaken, wouldCycle } from "./folder-tree.ts"
import { foldersSeenBy, mayFileIn, type Seen, wideningOf } from "./folder-access.ts"
import { grantsOf } from "./folder-grants.ts"
import { countsFor } from "./folder-count.ts"
import { validShareRows } from "./share-rows.ts"
import type { FolderRow } from "./folders-repo.ts"
import type { Principal } from "./service.ts"

export interface ArtifactFoldersShape {
  list(who: Principal): Effect.Effect<ReadonlyArray<ArtifactFolder>>
  /** `share` absent: private to its creator. Needs edit on the parent folder. */
  create(who: Principal, input: { readonly name: string; readonly parentId: string | null; readonly share?: ArtifactShare }): Effect.Effect<ArtifactFolder, FolderNotFound | FolderNameTaken | FolderDepthExceeded | ArtifactAccessInvalid>
  rename(who: Principal, id: string, name: string): Effect.Effect<ArtifactFolder, FolderNotFound | FolderNameTaken>
  /** Under a folder shared with people who cannot read this subtree today, a person must `confirm` who gains access. */
  move(who: Principal, id: string, parentId: string | null, confirm?: boolean): Effect.Effect<ArtifactFolder, FolderNotFound | FolderNameTaken | FolderDepthExceeded | FolderCycle | FolderWidens>
  /** The folder's own sharing, with what it inherits from its ancestors. */
  share(who: Principal, id: string): Effect.Effect<ArtifactShare, FolderNotFound>
  /** Its creator or an admin only. */
  setShare(who: Principal, id: string, share: ArtifactShare): Effect.Effect<ArtifactShare, FolderNotFound | ArtifactSharingForbidden | ArtifactAccessInvalid>
  /** The folder goes; its direct artifacts and subfolders move to its parent. */
  remove(who: Principal, id: string): Effect.Effect<void, FolderNotFound>
}
export class ArtifactFolders extends Context.Service<ArtifactFolders, ArtifactFoldersShape>()("ArtifactFolders") {}

const gone = Effect.fail(new FolderNotFound())
const lock = Semaphore.makeUnsafe(1)
const nodeOf = (r: FolderRow): FolderNode => ({ id: r.id, name: r.name, parentId: r.parentId, createdBy: r.createdBy })
const mayManage = (who: Principal, row: FolderRow) => who.type === "person" && (row.createdBy === who.id || who.role !== "member")
const toFolder = (who: Principal, r: FolderRow, access: AccessLevel): ArtifactFolder => ({ id: r.id, name: r.name, parentId: r.parentId, createdBy: r.createdBy, canManage: mayManage(who, r), access, createdAt: r.createdAt, updatedAt: r.updatedAt })
const changed = PubSub.publish(changes, { list: "artifacts" as const }).pipe(Effect.asVoid)

export const buildFolderService = (d: Deps): ArtifactFoldersShape => {
  /** A folder the principal sees and may manage, with everything seen (for the rules). */
  const manageable = (who: Principal, id: string) =>
    Effect.gen(function* () {
      const seen = yield* foldersSeenBy(d, who)
      const row = seen.all.find((f) => f.id === id)
      if (!row || !seen.visible.has(id) || !mayManage(who, row)) return yield* gone
      return { row, seen }
    })
  const level = (seen: Seen, id: string): AccessLevel => seen.access.get(id) ?? "none"
  const audit = (who: Principal, action: string, id: string, field: string, after: string) =>
    Effect.ignore(
      d.store.addAudit({
        id: crypto.randomUUID(), at: Date.now(), action, actorType: who.type === "agent" ? "agent" : "user", actorId: who.id,
        targetType: "artifact_folder", targetId: id, targetName: "", outcome: "success", reason: null, changes: [{ field, before: null, after }]
      })
    )
  const levels = (share: ArtifactShare) => ({ workspaceLevel: share.workspace, agentsLevel: share.agents })
  const rowsOf = (share: ArtifactShare) => share.rows.map((r) => ({ subject: r.subject, subjectId: r.id, level: r.level }))

  return {
    list: (who) =>
      Effect.gen(function* () {
        const seen = yield* foldersSeenBy(d, who)
        const counts = yield* countsFor(d, who, seen)
        return seen.all
          .filter((f) => seen.visible.has(f.id))
          .map((f) => ({ ...toFolder(who, f, level(seen, f.id)), shared: f.workspaceLevel !== "none" || f.agentsLevel !== "none" || seen.shares.some((r) => r.folderId === f.id && r.subjectId !== f.createdBy), ...(counts.has(f.id) && { count: counts.get(f.id)! }) }))
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }))
      }),
    create: (who, { name, parentId, share }) =>
      lock.withPermits(1)(
        Effect.gen(function* () {
          if (who.type !== "person") return yield* gone
          const seen = yield* foldersSeenBy(d, who)
          if (parentId !== null && !mayFileIn(seen, parentId)) return yield* gone
          if (!fitsDepth(seen.all, null, parentId)) return yield* Effect.fail(new FolderDepthExceeded({ max: MAX_FOLDER_DEPTH }))
          if (nameTaken(seen.all, parentId, name)) return yield* Effect.fail(new FolderNameTaken())
          if (share) yield* validShareRows(d, share)
          const at = Date.now()
          const row: FolderRow = { id: crypto.randomUUID(), name, parentId, createdBy: who.id, workspaceLevel: share?.workspace ?? "none", agentsLevel: share?.agents ?? "none", createdAt: at, updatedAt: at }
          yield* d.store.insertFolder(row, share ? rowsOf(share) : [])
          yield* changed
          return toFolder(who, row, "edit")
        })
      ),
    rename: (who, id, name) =>
      lock.withPermits(1)(
        Effect.gen(function* () {
          const { row, seen } = yield* manageable(who, id)
          if (nameTaken(seen.all, row.parentId, name, id)) return yield* Effect.fail(new FolderNameTaken())
          const next = { ...row, name, updatedAt: Date.now() }
          yield* d.store.patchFolder(id, { name, updatedAt: next.updatedAt })
          yield* changed
          return toFolder(who, next, level(seen, id))
        })
      ),
    move: (who, id, parentId, confirm) =>
      lock.withPermits(1)(
        Effect.gen(function* () {
          const { row, seen } = yield* manageable(who, id)
          if (parentId !== null && !mayFileIn(seen, parentId)) return yield* gone
          if (parentId === row.parentId) return toFolder(who, row, level(seen, id))
          const rest = seen.all.map(nodeOf)
          if (wouldCycle(rest, id, parentId)) return yield* Effect.fail(new FolderCycle())
          if (!fitsDepth(rest, id, parentId)) return yield* Effect.fail(new FolderDepthExceeded({ max: MAX_FOLDER_DEPTH }))
          if (nameTaken(rest, parentId, row.name, id)) return yield* Effect.fail(new FolderNameTaken())
          // The subtree inherits the new parent's access from now on: who gains must be confirmed by a person.
          const gains = yield* wideningOf(d, seen, { kind: "folder", id }, parentId)
          if (gains.length > 0 && !(who.type === "person" && confirm === true)) return yield* Effect.fail(new FolderWidens({ gains }))
          const next = { ...row, parentId, updatedAt: Date.now() }
          yield* d.store.patchFolder(id, { parentId, updatedAt: next.updatedAt })
          if (gains.length > 0) yield* audit(who, "artifact.folder_widened", id, "gains", JSON.stringify(gains))
          yield* changed
          return toFolder(who, next, level(seen, id))
        })
      ),
    share: (who, id) =>
      Effect.gen(function* () {
        const seen = yield* foldersSeenBy(d, who)
        const row = seen.all.find((f) => f.id === id)
        if (!row || !seen.visible.has(id)) return yield* gone
        const rows = seen.shares.filter((s) => s.folderId === id).map((s) => ({ subject: s.subject, id: s.subjectId, level: s.level }))
        const inherited = grantsOf(seen, row.parentId).map((g) => ({ subject: g.subject, ...(g.id !== undefined && { id: g.id }), level: g.level, folderId: g.folderId, from: g.from }))
        return { workspace: row.workspaceLevel, agents: row.agentsLevel, rows, ...(inherited.length > 0 && { inherited }) }
      }),
    setShare: (who, id, share) =>
      lock.withPermits(1)(
        Effect.gen(function* () {
          const seen = yield* foldersSeenBy(d, who)
          const row = seen.all.find((f) => f.id === id)
          if (!row || !seen.visible.has(id)) return yield* gone
          if (!mayManage(who, row)) return yield* Effect.fail(new ArtifactSharingForbidden())
          yield* validShareRows(d, share)
          yield* d.store.setFolderShare(id, levels(share), rowsOf(share), Date.now())
          yield* audit(who, "artifact.folder_share_changed", id, "share", JSON.stringify({ workspace: share.workspace, agents: share.agents, rows: share.rows }))
          yield* changed
          return { workspace: share.workspace, agents: share.agents, rows: share.rows }
        })
      ),
    remove: (who, id) =>
      lock.withPermits(1)(
        Effect.gen(function* () {
          const { row, seen } = yield* manageable(who, id)
          const all = seen.all
          // Subfolders land beside the folder that went: one whose name is taken there gets "(2)" rather than being refused.
          const taken = new Set(all.filter((f) => f.parentId === row.parentId && f.id !== id).map((f) => nameKey(f.name)))
          const renames = new Map<string, string>()
          for (const kid of all.filter((f) => f.parentId === id)) {
            const name = freeName(taken, kid.name)
            taken.add(nameKey(name))
            if (name !== kid.name) renames.set(kid.id, name)
          }
          // What was inside already inherited the parent's access through this folder, so nothing widens; only this folder's own sharing goes.
          yield* d.store.deleteFolderInto(id, row.parentId, renames, Date.now())
          yield* audit(who, "artifact.folder_deleted", id, "children_moved_to", row.parentId ?? "root")
          yield* changed
        })
      )
  }
}

export const ArtifactFoldersLive = Layer.effect(ArtifactFolders, Effect.map(artifactDeps, buildFolderService))
