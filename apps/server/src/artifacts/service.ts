// The only way routes, agent tools and the live core reach artifacts (spec 044, plan Q5). Two small tags, the shape of
// the artifacts port of spec 038: a reader (list, get, versions, share) and a writer (create, version, share, trash).
// The access check (`canRead`, `writable`) lives inside the implementation, never in a caller; "not allowed" answers
// `artifact.not_found`. One Layer provides both.
import type { FolderNotFound, FolderWidens } from "@zorel/contracts/artifact-folders"
import type { AccessLevel, ArtifactAccessInvalid, ArtifactKind, ArtifactMeta, ArtifactNotFound, ArtifactShare, ArtifactSharingForbidden, ArtifactTooLarge, ArtifactVersion, ArtifactViewOnly, EditableKind } from "@zorel/contracts/artifacts"
import { Context, type Effect } from "effect"
import type { BlobBody, ByteRange } from "./blob-store/blob-store"
import type { Author } from "./kinds/index"

/** Who asks: a person (with the role the guard resolved) or an agent working in a chat. */
export type Principal =
  | { readonly type: "person"; readonly id: string; readonly role: "owner" | "admin" | "member" }
  | { readonly type: "agent"; readonly id: string; readonly chatId: string | null }

export interface ArtifactFilter {
  readonly q?: string
  readonly kind?: ArtifactKind
  readonly owner?: string
  readonly chat?: string
  readonly project?: string
  /** undefined: every folder; null: the root only; a string: that folder. */
  readonly folder?: string | null
  readonly trashed?: boolean
  /** Also list what documents own (hidden by default; a search `q` finds them anyway). */
  readonly owned?: boolean
  readonly before?: number
  readonly limit?: number
}

/** An artifact's bytes ready to send: the headers' facts and a body that takes a range. */
export interface Opened {
  readonly meta: ArtifactMeta
  readonly contentType: string
  readonly size: number
  readonly etag: string
  readonly name: string
  readonly body: (range?: ByteRange) => Effect.Effect<BlobBody, ArtifactNotFound>
}

export interface ArtifactReaderShape {
  list(who: Principal, filter: ArtifactFilter): Effect.Effect<ReadonlyArray<ArtifactMeta>>
  get(who: Principal, id: string): Effect.Effect<ArtifactMeta, ArtifactNotFound>
  /** The level the principal has, or "none" (callers turn "none" into not-found). */
  level(who: Principal, id: string): Effect.Effect<AccessLevel>
  versions(who: Principal, id: string): Effect.Effect<ReadonlyArray<ArtifactVersion>, ArtifactNotFound>
  share(who: Principal, id: string): Effect.Effect<ArtifactShare, ArtifactNotFound>
  version(who: Principal, id: string, n: number): Effect.Effect<ArtifactVersion, ArtifactNotFound>
  /** The bytes of the current version, or of version `n`. */
  open(who: Principal, id: string, n?: number): Effect.Effect<Opened, ArtifactNotFound>
  /**
   * The bytes of an artifact for someone who holds a verified capability (a public link, see links.ts): no principal and
   * no access check, so only the link service calls it. Trashed and missing both answer not-found.
   */
  openShared(id: string, n?: number): Effect.Effect<Opened, ArtifactNotFound>
  /** A WebP thumbnail (96, 480 or 960 wide) of an image artifact; not-found when it has none. */
  thumb(who: Principal, id: string, width: number): Effect.Effect<Uint8Array, ArtifactNotFound>
  /** The lazy index: the row of an attachment or of a chat file, made when it is first shown (never by a disk scan). */
  indexAttachment(who: Principal, attachmentId: string): Effect.Effect<ArtifactMeta, ArtifactNotFound>
  indexChatFile(who: Principal, chatId: string, path: string): Effect.Effect<ArtifactMeta, ArtifactNotFound>
}

export interface NewOwnArtifact { readonly kind: EditableKind; readonly title: string; readonly chatId?: string; readonly projectId?: string; readonly parentId?: string; readonly folderId?: string }
export interface NewVersion { readonly bytes: Uint8Array; readonly contentType: string; readonly author: Author; readonly name?: string; readonly excerpt?: string }

/** A file the person sends: the body streams to the store, hashed while it is written. */
export interface Upload {
  readonly name: string
  readonly contentType: string
  readonly body: ReadableStream<Uint8Array> | Uint8Array
  readonly declaredSize?: number
  readonly title?: string
  readonly chatId?: string
  readonly projectId?: string
  readonly folderId?: string
  /** The board that owns this picture: it is kept out of the library and follows the board (trash, delete, access). */
  readonly parentId?: string
}

export interface ArtifactWriterShape {
  create(who: Principal, input: NewOwnArtifact): Effect.Effect<ArtifactMeta, ArtifactNotFound | ArtifactViewOnly | FolderNotFound>
  /** A new immutable version (object first, then the row); the one gate for writes is `writable` inside. */
  writeVersion(who: Principal, id: string, input: NewVersion): Effect.Effect<ArtifactVersion, ArtifactNotFound | ArtifactViewOnly | ArtifactTooLarge>
  /** For the live rooms only, with no access check: drops a superseded version, unless something still points at it. */
  dropVersion(id: string, n: number): Effect.Effect<void>
  setShare(who: Principal, id: string, share: ArtifactShare): Effect.Effect<ArtifactShare, ArtifactNotFound | ArtifactSharingForbidden | ArtifactAccessInvalid>
  trash(who: Principal, id: string): Effect.Effect<ArtifactMeta, ArtifactNotFound | ArtifactViewOnly>
  untrash(who: Principal, id: string): Effect.Effect<ArtifactMeta, ArtifactNotFound | ArtifactViewOnly>
  /** Only an artifact Zorel owns has a title of its own (a file or page keeps its source name). */
  rename(who: Principal, id: string, title: string): Effect.Effect<ArtifactMeta, ArtifactNotFound | ArtifactViewOnly>
  remove(who: Principal, id: string): Effect.Effect<void, ArtifactNotFound | ArtifactViewOnly>
  upload(who: Principal, input: Upload): Effect.Effect<ArtifactMeta, ArtifactNotFound | ArtifactViewOnly | ArtifactTooLarge | ArtifactAccessInvalid | FolderNotFound>
  /** Files an artifact in a folder (null: the root). Whoever edits it may file it, in a folder they edit. Filing under a folder shared with people who cannot read it widens access: `confirm` (a person only) lets it through, with an audit entry. */
  move(who: Principal, id: string, folderId: string | null, confirm?: boolean): Effect.Effect<ArtifactMeta, ArtifactNotFound | ArtifactViewOnly | FolderNotFound | FolderWidens>
  /** Makes version `n` the newest (a new version with its bytes; history is never rewritten). */
  restoreVersion(who: Principal, id: string, n: number): Effect.Effect<ArtifactMeta, ArtifactNotFound | ArtifactViewOnly>
  nameVersion(who: Principal, id: string, n: number, name: string | null): Effect.Effect<ArtifactVersion, ArtifactNotFound | ArtifactViewOnly>
  /** A new artifact of its own from version `n`. */
  copyVersion(who: Principal, id: string, n: number, title?: string): Effect.Effect<ArtifactMeta, ArtifactNotFound | ArtifactViewOnly>
}

export class ArtifactReader extends Context.Service<ArtifactReader, ArtifactReaderShape>()("ArtifactReader") {}
export class ArtifactWriter extends Context.Service<ArtifactWriter, ArtifactWriterShape>()("ArtifactWriter") {}
