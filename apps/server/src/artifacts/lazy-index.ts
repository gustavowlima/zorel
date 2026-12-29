// The lazy index (spec 044 Model): an attachment or a chat file gets its row the first time it is shown, never by
// scanning the disk. The index only points; the bytes stay with their owner.
import type { ArtifactKind } from "@zorel/contracts/artifacts"
import { type ContentKind, kindOfFile } from "@zorel/contracts/content-kind"
import { Effect } from "effect"
import { basename } from "node:path"
import { LOCAL_ACTOR } from "#server/access/access"
import { rawPath } from "#server/workspace/fs-ops"
import { type Deps, MAX_ARTIFACT_BYTES } from "./deps"
import type { ArtifactRow } from "./repo"

// What an indexed file is in Artefatos. Anything that is not one of these is "file" and opens in the 043 viewers.
const KIND_OF_CONTENT: Readonly<Partial<Record<ContentKind, ArtifactKind>>> = { image: "image", pdf: "pdf", html: "html" }
export const artifactKindOf = (name: string, mime?: string): ArtifactKind => KIND_OF_CONTENT[kindOfFile(name, mime).kind] ?? "file"

/** A chat-relative path as the index keeps it: `/` separators, no leading `./`; undefined when it could leave the folder. */
export const cleanRef = (path: string): string | undefined => {
  const parts = path.replaceAll("\\", "/").split("/").filter((p) => p !== "" && p !== ".")
  return parts.length === 0 || parts.includes("..") || /^[A-Za-z]:$/.test(parts[0]!) ? undefined : parts.join("/")
}

const owner = (d: Deps, chatId: string) => Effect.map(d.store.chatAccess(chatId), (c) => c?.ownerId ?? LOCAL_ACTOR.id)

const insert = (d: Deps, base: Pick<ArtifactRow, "kind" | "title" | "source" | "ref" | "chatId" | "projectId" | "ownerId">) =>
  Effect.gen(function* () {
    const at = Date.now()
    const row: ArtifactRow = { id: crypto.randomUUID(), excerpt: "", ownerType: "person", currentVersion: 0, trashedAt: null, parentId: null, folderId: null, thumbKey: null, workspaceLevel: "none", agentsLevel: "none", createdAt: at, updatedAt: at, ...base }
    yield* d.store.insertArtifact(row)
    return row
  })

/** The row of an attachment, made on first sight. undefined when the attachment is not there. */
export const indexAttachment = (d: Deps, attachmentId: string) =>
  Effect.gen(function* () {
    const a = yield* d.store.attachment(attachmentId)
    if (!a) return undefined
    const had = yield* d.store.artifactBySource("attachment", a.id, a.chatId)
    if (had) return had
    const access = yield* d.store.chatAccess(a.chatId)
    return yield* insert(d, { kind: artifactKindOf(a.name, a.mime), title: a.name, source: "attachment", ref: a.id, chatId: a.chatId, projectId: access?.projectId ?? null, ownerId: yield* owner(d, a.chatId) })
  })

/** The row of a file in a chat's folder (by real path, re-checked), made on first sight. undefined when it is not a file there. */
export const indexChatFile = (d: Deps, chatId: string, path: string) =>
  Effect.gen(function* () {
    const ref = cleanRef(path)
    const root = ref === undefined ? undefined : yield* d.chatRoot(chatId)
    if (ref === undefined || root === undefined) return undefined
    const ok = yield* Effect.try(() => rawPath(root, ref, MAX_ARTIFACT_BYTES)).pipe(Effect.as(true), Effect.orElseSucceed(() => false))
    if (!ok) return undefined
    const had = yield* d.store.artifactBySource("file", ref, chatId)
    if (had) return had
    const access = yield* d.store.chatAccess(chatId)
    return yield* insert(d, { kind: artifactKindOf(ref), title: basename(ref), source: "file", ref, chatId, projectId: access?.projectId ?? null, ownerId: yield* owner(d, chatId) })
  })

/** Attachments of a chat not yet in the index (database rows, no disk scan). */
export const indexChatAttachments = (d: Deps, chatId: string) =>
  Effect.gen(function* () {
    for (const a of yield* d.store.attachmentsOfChat(chatId)) yield* indexAttachment(d, a.id)
  })
