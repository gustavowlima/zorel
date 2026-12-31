// ArtifactReader and ArtifactWriter (spec 044): the one door to artifacts. Every method decides access first
// (levels.ts) and answers "not allowed" exactly like "not there". Writes put the object first, then the row.
import { FolderNotFound, FolderWidens } from "@zorel/contracts/artifact-folders"
import { type AccessLevel, ArtifactAccessInvalid, type ArtifactMeta, ArtifactNotFound, type ArtifactShare, ArtifactSharingForbidden, ArtifactTooLarge, type ArtifactVersion, ArtifactViewOnly } from "@zorel/contracts/artifacts"
import { Effect, Layer, Option, PubSub, Semaphore } from "effect"
import { People } from "#server/access/access"
import { changes } from "#server/lib/changes"
import { DataDir } from "#server/storage/data-dir"
import { Store } from "../db"
import { chatFolder, Workspace } from "#server/workspace/workspace"
import { atLeast, type ShareEntry } from "./access"
import { foldersSeenBy, mayFileIn, wideningOf } from "./folder-access"
import { grantsOf } from "./folder-grants"
import { validShareRows } from "./share-rows"
import { type BlobError, blobOf, bytesOf, streamOf } from "./blob-store/blob-store"
import { ArtifactStorage } from "./storage"
import { blobKey, type Deps, MAX_ARTIFACT_BYTES } from "./deps"
import { artifactKindOf, indexAttachment, indexChatAttachments, indexChatFile } from "./lazy-index"
import { levelFor, readsChat, worksIn } from "./levels"
import { tablesToSheets } from "./tables-to-sheets"
import { locate } from "./locate"
import { holdsRefs, indexRefs, refsOf } from "./refs/refs-index"
import type { ArtifactRow, ShareRowRecord, VersionRow } from "./repo"
import { ArtifactReader, ArtifactWriter, type ArtifactReaderShape, type ArtifactWriterShape, type NewVersion, type Principal } from "./service"
import { isThumbWidth, thumbnail } from "./thumbs"

const gone = Effect.fail(new ArtifactNotFound())
// ponytail: one process, one lock for version numbers; a per-artifact lock if writes ever contend.
const versionLock = Semaphore.makeUnsafe(1)
// `id` + `version` tell a client which artifact changed (no content): embeds of it resolve again, through the access check.
const changed = (id?: string, version?: number) => PubSub.publish(changes, { list: "artifacts" as const, ...(id !== undefined && { id }), ...(version !== undefined && { version }) }).pipe(Effect.asVoid)

// A blob failure from a version write: too large and a body that does not match are the caller's to hear; anything
// else is a defect (never shown).
const refuse = <A>(e: Effect.Effect<A, BlobError>): Effect.Effect<A, ArtifactTooLarge | ArtifactAccessInvalid> =>
  Effect.catch(e, (b): Effect.Effect<never, ArtifactTooLarge | ArtifactAccessInvalid> =>
    b._tag === "BlobTooLarge" ? Effect.fail(new ArtifactTooLarge({ max: b.max })) : b._tag === "BlobMismatch" ? Effect.fail(new ArtifactAccessInvalid({ message: "upload did not match its declared size" })) : Effect.die(b)
  )

const toVersion = (v: VersionRow): ArtifactVersion => ({ n: v.n, name: v.name, contentType: v.contentType, size: v.size, sha256: v.sha256, authorType: v.authorType, authorId: v.authorId, runId: v.runId, createdAt: v.createdAt })
const metaOf = (r: ArtifactRow, level: AccessLevel): ArtifactMeta => ({
  id: r.id, kind: r.kind, title: r.title, excerpt: r.excerpt, ownerType: r.ownerType, ownerId: r.ownerId, chatId: r.chatId, projectId: r.projectId, ...(r.parentId !== null && { parentId: r.parentId }), ...(r.folderId !== null && { folderId: r.folderId }), source: r.source,
  currentVersion: r.currentVersion, trashedAt: r.trashedAt, hasThumb: r.kind === "image", access: level === "none" ? "view" : level, createdAt: r.createdAt, updatedAt: r.updatedAt
})

export const buildArtifactService = (d: Deps) => {
  const entriesOf = (rows: ReadonlyArray<ShareRowRecord>): ShareEntry[] => rows.map((r) => ({ subject: r.subject, subjectId: r.subjectId, level: r.level }))
  const sharesOf = (id: string) => Effect.map(d.store.artifactShares(id), entriesOf)
  const levelOfRow = (row: ArtifactRow, who: Principal) => Effect.flatMap(sharesOf(row.id), (shares) => levelFor(d, row, shares, who))
  const inChat = (who: Principal, chatId: string) => (who.type === "person" ? readsChat(d, who, chatId) : Effect.succeed(who.chatId === chatId))

  /** The row and the level, or not-found when the principal has none (and view-only when it needs more than it has). */
  const reach = (who: Principal, id: string, need: "view" | "comment" | "edit") =>
    Effect.gen(function* () {
      const row = yield* d.store.artifact(id)
      if (!row) return yield* gone
      const level = yield* levelOfRow(row, who)
      if (level === "none") return yield* gone
      if (!atLeast(level, need)) return yield* Effect.fail(new ArtifactViewOnly())
      return { row, level }
    })
  const view = (who: Principal, id: string) => Effect.catchTag(reach(who, id, "view"), "artifact.view_only", () => gone) // "view" never fails with view_only
  const edit = (who: Principal, id: string) => reach(who, id, "edit")
  const metaFor = (who: Principal, row: ArtifactRow) => Effect.map(levelOfRow(row, who), (level) => metaOf(row, level))

  // The person who made it or an admin changes sharing; someone shared with only sees it.
  const mayShare = (who: Principal, row: ArtifactRow) => who.type === "person" && ((row.ownerType === "person" && row.ownerId === who.id) || who.role !== "member")

  const reader: ArtifactReaderShape = {
    list: (who, f) =>
      Effect.gen(function* () {
        if (f.chat && (yield* inChat(who, f.chat))) yield* indexChatAttachments(d, f.chat)
        const limit = f.limit ?? 100
        const out: ArtifactMeta[] = []
        const { limit: _limit, ...query } = f
        let before = f.before
        for (;;) {
          const page = yield* d.store.artifactRows({ ...query, before, limit: 200 })
          const shares = yield* d.store.artifactSharesOf(page.map((r) => r.id)) // one query for the page, not one per row
          for (const row of page) {
            const level = yield* levelFor(d, row, entriesOf(shares.get(row.id) ?? []), who)
            if (level !== "none") out.push(metaOf(row, level))
            if (out.length >= limit) return out
          }
          if (page.length < 200) return out
          before = page[page.length - 1]!.updatedAt
        }
      }),
    get: (who, id) => Effect.map(view(who, id), ({ row, level }) => metaOf(row, level)),
    level: (who, id) =>
      Effect.gen(function* () {
        const row = yield* d.store.artifact(id)
        return row ? yield* levelOfRow(row, who) : "none"
      }),
    versions: (who, id) => Effect.flatMap(view(who, id), ({ row }) => (row.source === "own" ? Effect.map(d.store.artifactVersions(row.id), (vs) => vs.map(toVersion)) : Effect.succeed([]))),
    version: (who, id, n) =>
      Effect.gen(function* () {
        const { row } = yield* view(who, id)
        const v = yield* d.store.artifactVersion(row.id, n)
        return v ? toVersion(v) : yield* gone
      }),
    share: (who, id) =>
      Effect.gen(function* () {
        const { row } = yield* view(who, id)
        const rows = yield* d.store.artifactShares(id)
        const inherited = row.folderId === null ? [] : grantsOf(yield* foldersSeenBy(d, who), row.folderId).map((g) => ({ subject: g.subject, ...(g.id !== undefined && { id: g.id }), level: g.level, folderId: g.folderId, from: g.from }))
        return { workspace: row.workspaceLevel, agents: row.agentsLevel, rows: rows.map((r) => ({ subject: r.subject, id: r.subjectId, level: r.level })), ...(inherited.length > 0 && { inherited }) }
      }),
    open: (who, id, n) =>
      Effect.gen(function* () {
        const { row, level } = yield* view(who, id)
        return { meta: metaOf(row, level), ...(yield* locate(d, row, n)) }
      }),
    openShared: (id, n) =>
      Effect.gen(function* () {
        const row = yield* d.store.artifact(id)
        if (!row || row.trashedAt !== null) return yield* gone
        return { meta: metaOf(row, "view"), ...(yield* locate(d, row, n)) }
      }),
    thumb: (who, id, width) =>
      Effect.gen(function* () {
        const { row } = yield* view(who, id)
        if (row.kind !== "image" || !isThumbWidth(width)) return yield* gone
        const body = yield* Effect.flatMap(locate(d, row), (found) => found.body()).pipe(Effect.flatMap(blobOf), Effect.catchTag("BlobIo", Effect.die))
        return yield* thumbnail(d.dataDir, row.id, row.currentVersion, width, () => body)
      }),
    indexAttachment: (who, attachmentId) =>
      Effect.gen(function* () {
        const a = yield* d.store.attachment(attachmentId)
        if (!a || !(yield* inChat(who, a.chatId))) return yield* gone
        const row = yield* indexAttachment(d, attachmentId)
        return row ? yield* metaFor(who, row) : yield* gone
      }),
    indexChatFile: (who, chatId, path) =>
      Effect.gen(function* () {
        if (!(yield* inChat(who, chatId))) return yield* gone
        const row = yield* indexChatFile(d, chatId, path)
        return row ? yield* metaFor(who, row) : yield* gone
      })
  }

  // The destination chat or project of a new artifact must be one the principal can see.
  const placeable = (who: Principal, chatId: string | undefined, projectId: string | undefined, folderId?: string) =>
    Effect.gen(function* () {
      if (folderId !== undefined && !mayFileIn(yield* foldersSeenBy(d, who), folderId)) return yield* Effect.fail(new FolderNotFound())
      if (chatId !== undefined && !(yield* inChat(who, chatId))) return yield* gone
      if (projectId !== undefined && (!(yield* d.store.project(projectId)) || !(yield* worksIn(d, who, projectId)))) return yield* gone
    })

  const newRow = (who: Principal, base: Pick<ArtifactRow, "kind" | "title"> & { chatId?: string | undefined; projectId?: string | undefined; parentId?: string | undefined; folderId?: string | undefined }): ArtifactRow => {
    const at = Date.now()
    return {
      id: crypto.randomUUID(), kind: base.kind, title: base.title, excerpt: "", ownerType: who.type, ownerId: who.id,
      chatId: base.chatId ?? (who.type === "agent" ? who.chatId : null), projectId: base.projectId ?? null, parentId: base.parentId ?? null, folderId: base.folderId ?? null,
      source: "own", ref: "", currentVersion: 0, trashedAt: null, thumbKey: null, workspaceLevel: "none", agentsLevel: "none", createdAt: at, updatedAt: at
    }
  }

  // The new version of an artifact Zorel owns: object, then number and row. Only those two are one at a time: the bytes
  // may be a slow upload, which must not hold every other save.
  const addVersion = (row: ArtifactRow, input: NewVersion & { readonly body?: ReadableStream<Uint8Array> | Uint8Array; readonly declaredSize?: number }) =>
    Effect.suspend(() => {
      const key = blobKey(row.id)
      const storage = d.blobs.active()
      let saved = false
      return Effect.gen(function* () {
        const stored = yield* refuse(d.blobs.of(storage).put(key, input.body ?? input.bytes, { maxBytes: MAX_ARTIFACT_BYTES, ...(input.declaredSize !== undefined && { size: input.declaredSize }) }))
        return yield* versionLock.withPermits(1)(
          Effect.gen(function* () {
            const n = (yield* d.store.artifact(row.id))!.currentVersion + 1
            const at = Date.now()
            const version: VersionRow = {
              artifactId: row.id, n, name: input.name ?? null, storage, blobKey: key, contentType: input.contentType, size: stored.size, sha256: stored.sha256,
              authorType: input.author.type, authorId: input.author.id, runId: input.author.runId ?? null, createdAt: at
            }
            const patch = { currentVersion: n, updatedAt: at, ...(input.excerpt !== undefined && { excerpt: input.excerpt }) }
            // Not left here: a row already saved would be taken for a failure, and its object deleted.
            yield* d.store.addArtifactVersion(version, patch).pipe(Effect.tap(() => Effect.sync(() => { saved = true })), Effect.uninterruptible)
            return version
          })
        )
      }).pipe(Effect.onError(() => (saved ? Effect.void : Effect.ignore(d.blobs.of(storage).delete(key)))))
    })
  const authorOf = (who: Principal): NewVersion["author"] => ({ type: who.type, id: who.id })
  const noBytes = new Uint8Array()

  // Backlinks (spec 044 embedded references): the embedder's index is rebuilt from what was just saved. A restore or a copy
  // streams its bytes, so those read the new current version back (only boards and documents hold references).
  const reindex = (row: ArtifactRow) =>
    holdsRefs(row.kind)
      ? Effect.flatMap(d.store.artifact(row.id), (fresh) =>
          fresh
            ? locate(d, fresh).pipe(Effect.flatMap((file) => file.body()), Effect.flatMap(bytesOf), Effect.flatMap((bytes) => indexRefs(d.store, row.id, row.kind, bytes)), Effect.ignore)
            : Effect.void
        )
      : Effect.void

  // An embed may pin a version (`ref.v`), which only the embedder's saved bytes say. Unreadable counts as pinned.
  const pinned = (id: string, n: number) =>
    Effect.gen(function* () {
      for (const from of new Set((yield* d.store.artifactRefsTo(id)).map((r) => r.fromArtifact))) {
        const row = yield* d.store.artifact(from)
        if (!row) continue
        const bytes = yield* locate(d, row).pipe(Effect.flatMap((file) => file.body()), Effect.flatMap(bytesOf))
        if (refsOf(row.kind, bytes).some((r) => r.artifact === id && r.v === n)) return true
      }
      return false
    }).pipe(Effect.orElseSucceed(() => true))

  const validRows = (share: ArtifactShare) => validShareRows(d, share)

  // A change of sharing is recorded with the ids and levels, never the title.
  const audit = (who: Principal, id: string, before: ArtifactShare, after: ArtifactShare) => {
    const show = (s: ArtifactShare) => JSON.stringify({ workspace: s.workspace, agents: s.agents, rows: s.rows })
    return Effect.ignore(
      d.store.addAudit({
        id: crypto.randomUUID(), at: Date.now(), action: "artifact.share_changed", actorType: who.type === "agent" ? "agent" : "user", actorId: who.id,
        targetType: "artifact", targetId: id, targetName: "", outcome: "success", reason: null, changes: [{ field: "share", before: show(before), after: show(after) }]
      })
    )
  }

  const auditWidened = (who: Principal, targetType: string, id: string, gains: ReadonlyArray<object>) =>
    Effect.ignore(
      d.store.addAudit({
        id: crypto.randomUUID(), at: Date.now(), action: "artifact.folder_widened", actorType: who.type === "agent" ? "agent" : "user", actorId: who.id,
        targetType, targetId: id, targetName: "", outcome: "success", reason: null, changes: [{ field: "gains", before: null, after: JSON.stringify(gains) }]
      })
    )

  /** The kinds that own artifacts: a document's inline sheets, a board's pictures, the file a sheet came from (spec 064). */
  const OWNERS: ReadonlySet<string> = new Set(["document", "board", "sheet"])
  // A document's inline sheets follow it into the trash and back, and go when it is deleted for good.
  const patchChildren = (row: ArtifactRow, set: { trashedAt: number | null }) =>
    OWNERS.has(row.kind) ? Effect.flatMap(d.store.artifactChildren(row.id), (kids) => Effect.forEach(kids, (k) => d.store.patchArtifact(k.id, set), { discard: true })) : Effect.void

  const writer: ArtifactWriterShape = {
    create: (who, input) =>
      Effect.gen(function* () {
        yield* placeable(who, input.chatId, input.projectId, input.folderId)
        // An owned artifact (an inline sheet) needs a document the caller edits, and lives where that document lives.
        const parent = input.parentId === undefined ? undefined : (yield* edit(who, input.parentId)).row
        if (parent && (parent.kind !== "document" || parent.trashedAt !== null || input.kind !== "sheet")) return yield* gone
        const row = newRow(who, parent ? { ...input, chatId: parent.chatId ?? undefined, projectId: parent.projectId ?? undefined, folderId: undefined } : input)
        yield* d.store.insertArtifact(row)
        yield* changed()
        return metaOf(row, "edit")
      }),
    writeVersion: (who, id, input) =>
      Effect.gen(function* () {
        const { row } = yield* edit(who, id)
        if (row.source !== "own") return yield* Effect.fail(new ArtifactViewOnly()) // bytes that have an owner elsewhere are not rewritten here
        const v = yield* addVersion(row, input)
        yield* indexRefs(d.store, row.id, row.kind, input.bytes)
        yield* changed(row.id, v.n)
        return toVersion(v)
      }).pipe(Effect.catchTag("artifact.access_invalid", Effect.die)),
    dropVersion: (id, n) =>
      Effect.gen(function* () {
        if (yield* pinned(id, n)) return
        const dropped = yield* d.store.dropArtifactVersion(id, n)
        if (!dropped) return
        yield* Effect.ignore(d.blobs.of(dropped.storage).delete(dropped.blobKey)) // a leftover is the reconciler's
        yield* changed(id, (yield* d.store.artifact(id))?.currentVersion) // a history read before this still lists it
      }),
    setShare: (who, id, share) =>
      Effect.gen(function* () {
        const { row } = yield* view(who, id)
        if (!mayShare(who, row)) return yield* Effect.fail(new ArtifactSharingForbidden())
        const rows = yield* validRows(share)
        const before = yield* reader.share(who, id)
        yield* d.store.setArtifactShare(id, { workspaceLevel: share.workspace, agentsLevel: share.agents }, rows.map((r) => ({ subject: r.subject, subjectId: r.id, level: r.level })))
        yield* audit(who, id, before, share)
        yield* changed(id, row.currentVersion)
        return share
      }),
    trash: (who, id) =>
      Effect.gen(function* () {
        const { row, level } = yield* edit(who, id)
        const at = Date.now()
        yield* d.store.patchArtifact(id, { trashedAt: at })
        yield* patchChildren(row, { trashedAt: at })
        yield* changed(id, row.currentVersion)
        return metaOf({ ...row, trashedAt: at }, level)
      }),
    untrash: (who, id) =>
      Effect.gen(function* () {
        const { row, level } = yield* edit(who, id)
        yield* d.store.patchArtifact(id, { trashedAt: null })
        yield* patchChildren(row, { trashedAt: null })
        yield* changed(id, row.currentVersion)
        return metaOf({ ...row, trashedAt: null }, level)
      }),
    rename: (who, id, title) =>
      Effect.gen(function* () {
        const { row, level } = yield* edit(who, id)
        if (row.source !== "own") return yield* Effect.fail(new ArtifactViewOnly())
        yield* d.store.patchArtifact(id, { title })
        yield* changed(id, row.currentVersion)
        return metaOf({ ...row, title }, level)
      }),
    move: (who, id, folderId, confirm) =>
      Effect.gen(function* () {
        const { row, level } = yield* edit(who, id)
        if (row.parentId !== null) return yield* gone // an inline sheet moves with its document
        const seen = yield* foldersSeenBy(d, who)
        if (folderId !== null && !mayFileIn(seen, folderId)) return yield* Effect.fail(new FolderNotFound())
        // Filing under a folder shared with people who cannot read it today widens it: a person confirms who gains, an agent never does.
        const gains = yield* wideningOf(d, seen, { kind: "artifact", row }, folderId)
        if (gains.length > 0 && !(who.type === "person" && confirm === true)) return yield* Effect.fail(new FolderWidens({ gains }))
        yield* d.store.patchArtifact(id, { folderId })
        if (gains.length > 0) yield* auditWidened(who, "artifact", id, gains)
        yield* changed(id, row.currentVersion)
        return metaOf({ ...row, folderId }, level)
      }),
    remove: (who, id) =>
      Effect.gen(function* () {
        const { row } = yield* edit(who, id)
        if (row.source === "own") for (const v of yield* d.store.artifactVersions(id)) yield* Effect.ignore(d.blobs.of(v.storage).delete(v.blobKey)) // an orphan object only wastes disk
        if (OWNERS.has(row.kind)) for (const kid of yield* d.store.artifactChildren(id)) yield* Effect.ignore(writer.remove(who, kid.id))
        yield* d.store.deleteArtifact(id)
        yield* changed(id, row.currentVersion)
      }).pipe(Effect.uninterruptible), // left halfway, it would still be listed with its files gone
    upload: (who, input) =>
      Effect.gen(function* () {
        yield* placeable(who, input.chatId, input.projectId, input.folderId)
        const name = input.name.trim().slice(0, 200) || "file"
        // A picture placed in a board or a document belongs to it (hidden from the library, follows the board); only a board the caller edits can own one.
        const parent = input.parentId === undefined ? undefined : (yield* edit(who, input.parentId)).row
        if (parent && (!OWNERS.has(parent.kind) || parent.trashedAt !== null)) return yield* gone
        const base = { kind: artifactKindOf(name, input.contentType), title: (input.title?.trim() || name).slice(0, 200) }
        const row = newRow(who, parent ? { ...base, parentId: parent.id, chatId: parent.chatId ?? undefined, projectId: parent.projectId ?? undefined } : { ...base, chatId: input.chatId, projectId: input.projectId, folderId: input.folderId })
        yield* d.store.insertArtifact(row)
        // No row without its object: a refused or failed upload takes the row back.
        yield* addVersion(row, { bytes: noBytes, body: input.body, contentType: input.contentType, author: authorOf(who), ...(input.declaredSize !== undefined && { declaredSize: input.declaredSize }) }).pipe(
          Effect.onError(() => Effect.ignore(d.store.deleteArtifact(row.id)))
        )
        yield* changed()
        return metaOf((yield* d.store.artifact(row.id))!, "edit")
      }),
    restoreVersion: (who, id, n) =>
      Effect.gen(function* () {
        const { row, level } = yield* edit(who, id)
        const v = row.source === "own" ? yield* d.store.artifactVersion(id, n) : undefined
        if (!v) return yield* gone
        const body = yield* d.blobs.of(v.storage).get(v.blobKey).pipe(Effect.catch(() => gone))
        yield* addVersion(row, { bytes: noBytes, body: streamOf(body.body), contentType: v.contentType, author: authorOf(who) }).pipe(Effect.catch(Effect.die))
        yield* reindex(row)
        const now = (yield* d.store.artifact(id))!
        yield* changed(id, now.currentVersion)
        return metaOf(now, level)
      }),
    nameVersion: (who, id, n, name) =>
      Effect.gen(function* () {
        const { row } = yield* edit(who, id)
        const v = row.source === "own" ? yield* d.store.artifactVersion(id, n) : undefined
        if (!v) return yield* gone
        yield* d.store.nameArtifactVersion(id, n, name)
        return toVersion({ ...v, name })
      }),
    copyVersion: (who, id, n, title) =>
      Effect.gen(function* () {
        const { row } = yield* view(who, id)
        const v = row.source === "own" ? yield* d.store.artifactVersion(id, n) : undefined
        if (!v) return yield* gone
        const body = yield* d.blobs.of(v.storage).get(v.blobKey).pipe(Effect.catch(() => gone))
        const copy = newRow(who, { kind: row.kind, title: (title ?? row.title).slice(0, 200), chatId: row.chatId ?? undefined, projectId: row.projectId ?? undefined, parentId: row.parentId ?? undefined, folderId: row.folderId ?? undefined })
        yield* d.store.insertArtifact(copy)
        yield* addVersion(copy, { bytes: noBytes, body: streamOf(body.body), contentType: v.contentType, author: authorOf(who) }).pipe(
          Effect.onError(() => Effect.ignore(d.store.deleteArtifact(copy.id))),
          Effect.catch(Effect.die)
        )
        yield* reindex(copy)
        yield* changed(copy.id, 1)
        return metaOf((yield* d.store.artifact(copy.id))!, "edit")
      })
  }

  return { reader, writer }
}

export const artifactDeps = Effect.gen(function* () {
  const store = yield* Store
  const blobs = (yield* ArtifactStorage).backends
  const dataDir = yield* DataDir
  const workspace = yield* Effect.serviceOption(Workspace)
  // chatFolder reads the store from its context; the workspace service is optional (tests run without one).
  const chatRoot = (chatId: string) =>
    Option.isSome(workspace) ? chatFolder(chatId).pipe(Effect.provideService(Store, store), Effect.provideService(Workspace, workspace.value)) : Effect.succeed(undefined)
  return { store, blobs, dataDir, chatRoot } satisfies Deps
})

/** Both tags from one build over the real store, blob store and data folder. The rooms read through the reader, so none opens before the old tables are sheets. */
export const ArtifactServiceLive = Layer.mergeAll(
  Layer.effect(ArtifactReader, Effect.flatMap(artifactDeps, (d) => Effect.as(tablesToSheets(d), buildArtifactService(d).reader))),
  Layer.effect(ArtifactWriter, Effect.map(artifactDeps, (d) => buildArtifactService(d).writer))
)
