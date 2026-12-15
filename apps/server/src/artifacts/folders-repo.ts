// The folders section of the store (spec 044): rows of `artifact_folders` and the folder column of artifacts. No access
// decision is made here; the folders service and ArtifactService do that. Merged into the repository by db.ts.
import { and, eq, isNotNull, isNull } from "drizzle-orm"
import { Effect } from "effect"
import type { Core } from "../repo/core.ts"
import { artifactFolders, artifactFolderShares, artifacts } from "../schema.ts"

export type FolderRow = typeof artifactFolders.$inferSelect
export type FolderShareRow = typeof artifactFolderShares.$inferSelect
type Rows = ReadonlyArray<Omit<FolderShareRow, "folderId">>

export const foldersRepo = ({ db, first }: Core) => ({
  allFolders: () => Effect.orDie(db.select().from(artifactFolders)),
  folder: (id: string) => Effect.orDie(db.select().from(artifactFolders).where(eq(artifactFolders.id, id)).pipe(Effect.map(first))),
  allFolderShares: () => Effect.orDie(db.select().from(artifactFolderShares)),
  /** A new folder and its share rows land together. */
  insertFolder: (row: typeof artifactFolders.$inferInsert, rows: Rows = []) =>
    Effect.orDie(
      db.transaction((tx) =>
        Effect.gen(function* () {
          yield* tx.insert(artifactFolders).values(row)
          if (rows.length) yield* tx.insert(artifactFolderShares).values(rows.map((r) => ({ ...r, folderId: row.id })))
        })
      )
    ),
  // The two base levels and the rows, replaced together (like an artifact's share).
  setFolderShare: (id: string, levels: { workspaceLevel: FolderRow["workspaceLevel"]; agentsLevel: FolderRow["agentsLevel"] }, rows: Rows, at: number) =>
    Effect.orDie(
      db.transaction((tx) =>
        Effect.gen(function* () {
          yield* tx.update(artifactFolders).set({ ...levels, updatedAt: at }).where(eq(artifactFolders.id, id))
          yield* tx.delete(artifactFolderShares).where(eq(artifactFolderShares.folderId, id))
          if (rows.length) yield* tx.insert(artifactFolderShares).values(rows.map((r) => ({ ...r, folderId: id })))
        })
      )
    ),
  patchFolder: (id: string, set: Partial<typeof artifactFolders.$inferInsert>) => Effect.orDie(db.update(artifactFolders).set(set).where(eq(artifactFolders.id, id)).pipe(Effect.asVoid)),
  // The artifacts filed in any folder and not in the trash: the folders service asks which of them a person reads.
  artifactsInFolders: () => Effect.orDie(db.select().from(artifacts).where(and(isNotNull(artifacts.folderId), isNull(artifacts.trashedAt)))),
  /**
   * Deletes a folder: its direct artifacts and subfolders go to the folder's parent (`under`, null = root) in the same
   * transaction, so nothing is ever left pointing at a folder that is gone. `renames` are the new names of subfolders that
   * would have collided with a sibling there.
   */
  deleteFolderInto: (id: string, under: string | null, renames: ReadonlyMap<string, string>, at: number) =>
    Effect.orDie(
      db.transaction((tx) =>
        Effect.gen(function* () {
          yield* tx.update(artifacts).set({ folderId: under }).where(eq(artifacts.folderId, id))
          for (const [kid, name] of renames) yield* tx.update(artifactFolders).set({ name }).where(eq(artifactFolders.id, kid))
          yield* tx.update(artifactFolders).set({ parentId: under, updatedAt: at }).where(eq(artifactFolders.parentId, id))
          yield* tx.delete(artifactFolderShares).where(eq(artifactFolderShares.folderId, id))
          yield* tx.delete(artifactFolders).where(eq(artifactFolders.id, id))
        })
      )
    )
})
