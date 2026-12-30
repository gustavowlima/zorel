// The artifacts section of the store (spec 044): rows of the index, its saved versions and its share rows. No access
// decision is made here; ArtifactService does that. Merged into the repository by db.ts like every other section.
import { and, desc, eq, inArray, isNotNull, isNull, lt, ne, notExists, sql } from "drizzle-orm"
import { Effect } from "effect"
import type { Core } from "../repo/core"
import { attachments, artifactChats, artifactLinks, artifactRefs, artifacts, artifactShares, artifactThreads, artifactVersions, liveState, liveUpdates } from "../schema"

export type ArtifactRow = typeof artifacts.$inferSelect
export type NewArtifactRow = typeof artifacts.$inferInsert
export type VersionRow = typeof artifactVersions.$inferSelect
export type ShareRowRecord = typeof artifactShares.$inferSelect
export type LinkRow = typeof artifactLinks.$inferSelect
export type RefRow = typeof artifactRefs.$inferSelect
export interface ListQuery {
  readonly q?: string | undefined
  readonly kind?: ArtifactRow["kind"] | undefined
  readonly owner?: string | undefined
  readonly chat?: string | undefined
  readonly project?: string | undefined
  /** undefined: every folder; null: the root only; a string: that folder. */
  readonly folder?: string | null | undefined
  readonly trashed?: boolean | undefined
  /** Also the artifacts owned by a document (hidden otherwise, unless the list is a search). */
  readonly owned?: boolean | undefined
  readonly before?: number | undefined
  readonly limit: number
}

const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`

export const artifactsRepo = ({ db, first }: Core) => ({
  artifact: (id: string) => Effect.orDie(db.select().from(artifacts).where(eq(artifacts.id, id)).pipe(Effect.map(first))),
  // Newest first. Filtering by what the person may see is the service's; it pages with `before` until it has enough.
  artifactRows: (f: ListQuery) =>
    Effect.orDie(
      db
        .select()
        .from(artifacts)
        .where(
          and(
            f.trashed ? isNotNull(artifacts.trashedAt) : isNull(artifacts.trashedAt),
            f.owned || f.q ? undefined : isNull(artifacts.parentId),
            f.kind ? eq(artifacts.kind, f.kind) : undefined,
            f.owner ? eq(artifacts.ownerId, f.owner) : undefined,
            f.chat ? eq(artifacts.chatId, f.chat) : undefined,
            f.project ? eq(artifacts.projectId, f.project) : undefined,
            f.folder === undefined ? undefined : f.folder === null ? isNull(artifacts.folderId) : eq(artifacts.folderId, f.folder),
            f.before !== undefined ? lt(artifacts.updatedAt, f.before) : undefined,
            f.q ? sql`(${artifacts.title} like ${like(f.q)} escape '\\' or ${artifacts.excerpt} like ${like(f.q)} escape '\\')` : undefined
          )
        )
        .orderBy(desc(artifacts.updatedAt), sql`rowid desc`)
        .limit(f.limit)
    ),
  /** The artifacts a document owns (its inline sheets), trashed or not. */
  artifactChildren: (parentId: string) => Effect.orDie(db.select().from(artifacts).where(eq(artifacts.parentId, parentId))),
  artifactBySource: (source: ArtifactRow["source"], ref: string, chatId: string | null) =>
    Effect.orDie(
      db
        .select()
        .from(artifacts)
        .where(and(eq(artifacts.source, source), eq(artifacts.ref, ref), chatId === null ? isNull(artifacts.chatId) : eq(artifacts.chatId, chatId)))
        .pipe(Effect.map(first))
    ),
  insertArtifact: (row: NewArtifactRow) => Effect.orDie(db.insert(artifacts).values(row).pipe(Effect.asVoid)),
  patchArtifact: (id: string, set: Partial<NewArtifactRow>) => Effect.orDie(db.update(artifacts).set(set).where(eq(artifacts.id, id)).pipe(Effect.asVoid)),
  deleteArtifact: (id: string) => Effect.orDie(db.delete(artifacts).where(eq(artifacts.id, id)).pipe(Effect.asVoid)),

  artifactVersions: (id: string) => Effect.orDie(db.select().from(artifactVersions).where(eq(artifactVersions.artifactId, id)).orderBy(desc(artifactVersions.n))),
  artifactVersion: (id: string, n: number) =>
    Effect.orDie(db.select().from(artifactVersions).where(and(eq(artifactVersions.artifactId, id), eq(artifactVersions.n, n))).pipe(Effect.map(first))),
  insertArtifactVersion: (row: typeof artifactVersions.$inferInsert) => Effect.orDie(db.insert(artifactVersions).values(row).pipe(Effect.asVoid)),
  // The version row and the artifact's pointer to it land together: a version nothing points at, or a pointer to none, never shows.
  addArtifactVersion: (row: typeof artifactVersions.$inferInsert, patch: Partial<NewArtifactRow>) =>
    Effect.orDie(
      db.transaction((tx) =>
        Effect.gen(function* () {
          yield* tx.insert(artifactVersions).values(row)
          yield* tx.update(artifacts).set(patch).where(eq(artifacts.id, row.artifactId))
        })
      )
    ),
  // Deletes a version's row unless it is named, current or behind a public link, all in one statement; answers the row that went.
  dropArtifactVersion: (id: string, n: number) =>
    Effect.orDie(
      db
        .delete(artifactVersions)
        .where(
          and(
            eq(artifactVersions.artifactId, id),
            eq(artifactVersions.n, n),
            isNull(artifactVersions.name),
            notExists(db.select({ id: artifacts.id }).from(artifacts).where(and(eq(artifacts.id, id), eq(artifacts.currentVersion, n)))),
            notExists(db.select({ id: artifactLinks.id }).from(artifactLinks).where(and(eq(artifactLinks.artifactId, id), eq(artifactLinks.version, n), isNull(artifactLinks.revokedAt))))
          )
        )
        .returning()
        .pipe(Effect.map(first))
    ),
  nameArtifactVersion: (id: string, n: number, name: string | null) =>
    Effect.orDie(db.update(artifactVersions).set({ name }).where(and(eq(artifactVersions.artifactId, id), eq(artifactVersions.n, n))).pipe(Effect.asVoid)),

  // The share rows of many artifacts in one query (a list page), grouped by artifact id.
  artifactSharesOf: (ids: ReadonlyArray<string>) =>
    ids.length
      ? Effect.orDie(db.select().from(artifactShares).where(inArray(artifactShares.artifactId, [...ids]))).pipe(
          Effect.map((rows) => {
            const byId = new Map<string, ShareRowRecord[]>()
            for (const r of rows) byId.set(r.artifactId, [...(byId.get(r.artifactId) ?? []), r])
            return byId
          })
        )
      : Effect.succeed(new Map<string, ShareRowRecord[]>()),
  artifactShares: (id: string) => Effect.orDie(db.select().from(artifactShares).where(eq(artifactShares.artifactId, id))),
  // The two base levels and the rows, replaced together: a half-saved share would widen or narrow by accident.
  setArtifactShare: (id: string, levels: { workspaceLevel: ArtifactRow["workspaceLevel"]; agentsLevel: ArtifactRow["agentsLevel"] }, rows: ReadonlyArray<Omit<ShareRowRecord, "artifactId">>) =>
    Effect.orDie(
      db.transaction((tx) =>
        Effect.gen(function* () {
          yield* tx.update(artifacts).set(levels).where(eq(artifacts.id, id))
          yield* tx.delete(artifactShares).where(eq(artifactShares.artifactId, id))
          if (rows.length) yield* tx.insert(artifactShares).values(rows.map((r) => ({ ...r, artifactId: id })))
        })
      )
    ),

  // The chats a person used for an artifact, the last used first (plan 3.6).
  artifactChatsOf: (id: string, personId: string) =>
    Effect.orDie(db.select().from(artifactChats).where(and(eq(artifactChats.artifactId, id), eq(artifactChats.personId, personId))).orderBy(desc(artifactChats.usedAt))),
  touchArtifactChat: (id: string, chatId: string, personId: string, at: number) =>
    Effect.orDie(
      db.insert(artifactChats).values({ artifactId: id, chatId, personId, usedAt: at }).onConflictDoUpdate({ target: [artifactChats.artifactId, artifactChats.chatId, artifactChats.personId], set: { usedAt: at } }).pipe(Effect.asVoid)
    ),

  // Storage jobs (spec 044): the reconciler compares objects with these rows; the migration moves a version at a time.
  allArtifactVersions: () => Effect.orDie(db.select({ artifactId: artifactVersions.artifactId, n: artifactVersions.n, blobKey: artifactVersions.blobKey, storage: artifactVersions.storage }).from(artifactVersions)),
  versionsNotIn: (storage: VersionRow["storage"], limit: number) => Effect.orDie(db.select().from(artifactVersions).where(ne(artifactVersions.storage, storage)).limit(limit)),
  setVersionStorage: (id: string, n: number, storage: VersionRow["storage"]) =>
    Effect.orDie(db.update(artifactVersions).set({ storage }).where(and(eq(artifactVersions.artifactId, id), eq(artifactVersions.n, n))).pipe(Effect.asVoid)),
  // Excerpt backfill: the own editable artifacts, and a write of the excerpt column alone (updatedAt stays, so the list order does not move).
  ownEditableRows: () =>
    Effect.orDie(db.select().from(artifacts).where(and(eq(artifacts.source, "own"), isNull(artifacts.trashedAt), inArray(artifacts.kind, ["document", "sheet", "board"])))),
  setExcerpt: (id: string, excerpt: string) => Effect.orDie(db.update(artifacts).set({ excerpt }).where(eq(artifacts.id, id)).pipe(Effect.asVoid)),
  ownTrashedBefore: (at: number) => Effect.orDie(db.select().from(artifacts).where(and(eq(artifacts.source, "own"), isNotNull(artifacts.trashedAt), lt(artifacts.trashedAt, at)))),

  /** The artifacts still saved as data tables, a kind that no longer exists (tables-to-sheets.ts), in the trash too. */
  tableRows: () => Effect.orDie(db.select().from(artifacts).where(sql`${artifacts.kind} = 'table'`)),
  threadAnchors: (artifactId: string) => Effect.orDie(db.select({ id: artifactThreads.id, anchor: artifactThreads.anchor }).from(artifactThreads).where(eq(artifactThreads.artifactId, artifactId))),
  // All of it or none: a sheet with a table's live state would open empty. updatedAt stays, so the list keeps its order.
  tableToSheet: (id: string, to: { readonly live?: Uint8Array; readonly excerpt?: string; readonly anchors: ReadonlyArray<{ readonly id: string; readonly anchor: string; readonly anchorKey: string }> }) =>
    Effect.orDie(
      db.transaction((tx) =>
        Effect.gen(function* () {
          yield* tx.update(artifacts).set({ kind: "sheet", ...(to.excerpt !== undefined && { excerpt: to.excerpt }) }).where(eq(artifacts.id, id))
          if (to.live) {
            yield* tx.delete(liveUpdates).where(eq(liveUpdates.artifactId, id))
            const state = Buffer.from(to.live)
            yield* tx.insert(liveState).values({ artifactId: id, state, updatedAt: Date.now() }).onConflictDoUpdate({ target: liveState.artifactId, set: { state } })
          }
          for (const { id: thread, ...set } of to.anchors) yield* tx.update(artifactThreads).set(set).where(eq(artifactThreads.id, thread))
        })
      )
    ),

  // Public links: only the hash of the token is stored.
  insertLink: (row: typeof artifactLinks.$inferInsert) => Effect.orDie(db.insert(artifactLinks).values(row).pipe(Effect.asVoid)),
  link: (id: string) => Effect.orDie(db.select().from(artifactLinks).where(eq(artifactLinks.id, id)).pipe(Effect.map(first))),
  linkByHash: (hash: string) => Effect.orDie(db.select().from(artifactLinks).where(eq(artifactLinks.tokenHash, hash)).pipe(Effect.map(first))),
  linksOf: (artifactId: string) => Effect.orDie(db.select().from(artifactLinks).where(eq(artifactLinks.artifactId, artifactId)).orderBy(desc(artifactLinks.createdAt))),
  revokeLink: (id: string, at: number) => Effect.orDie(db.update(artifactLinks).set({ revokedAt: at }).where(and(eq(artifactLinks.id, id), isNull(artifactLinks.revokedAt))).pipe(Effect.asVoid)),
  countLinkUse: (id: string, at: number) => Effect.orDie(db.update(artifactLinks).set({ uses: sql`${artifactLinks.uses} + 1`, lastUsedAt: at }).where(eq(artifactLinks.id, id)).pipe(Effect.asVoid)),

  // Backlinks: the rows of one embedder are replaced together (a half-rebuilt index would hide or invent a "used in").
  replaceArtifactRefs: (from: string, rows: ReadonlyArray<Omit<RefRow, "fromArtifact">>) =>
    Effect.orDie(
      db.transaction((tx) =>
        Effect.gen(function* () {
          yield* tx.delete(artifactRefs).where(eq(artifactRefs.fromArtifact, from))
          if (rows.length) yield* tx.insert(artifactRefs).values(rows.map((r) => ({ ...r, fromArtifact: from })))
        })
      )
    ),
  artifactRefsTo: (to: string) => Effect.orDie(db.select().from(artifactRefs).where(eq(artifactRefs.toArtifact, to))),

  // What a chat's attachments are, for the lazy index (rows of the database, never a scan of the disk).
  attachmentsOfChat: (chatId: string) => Effect.orDie(db.select().from(attachments).where(eq(attachments.chatId, chatId)))
})
