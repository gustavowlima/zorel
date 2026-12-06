// Artifacts (spec 044): the index of what people and agents made or uploaded, who may read and write each, its saved
// versions, and the routes of the Artefatos screen. Bytes (upload, download with Range) are raw routes outside HttpApi,
// like the chat attachments. The access check lives in the server's ArtifactService, never in a route.
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiError, HttpApiGroup, HttpApiSchema } from "effect/http-api"
import { BoardOp } from "./board.ts"
import { DocOp } from "./doc.ts"
import { Id, Millis } from "./entities.ts"
import { SheetOp } from "./sheet.ts"

export { Awareness, livePath } from "./live.ts"

export const EDITABLE_KINDS = ["document", "sheet", "board"] as const
export const ARTIFACT_KINDS = [...EDITABLE_KINDS, "image", "pdf", "html", "diagram", "file"] as const
export const EditableKind = Schema.Literals(EDITABLE_KINDS)
export type EditableKind = typeof EditableKind.Type
export const ArtifactKind = Schema.Literals(ARTIFACT_KINDS)
export type ArtifactKind = typeof ArtifactKind.Type
export const isEditableKind = (kind: string): kind is EditableKind => (EDITABLE_KINDS as readonly string[]).includes(kind)

/** The ops an agent sends, per editable kind (a lookup, never a chain on the kind). */
export const KIND_OPS = { document: DocOp, sheet: SheetOp, board: BoardOp } as const
export type KindOp<K extends EditableKind> = (typeof KIND_OPS)[K]["Type"]

export const AccessLevel = Schema.Literals(["none", "view", "edit"])
export type AccessLevel = typeof AccessLevel.Type
/** What the caller may do with an artifact. */
export const MyAccess = Schema.Literals(["view", "edit"])

export const ArtifactSource = Schema.Literals(["attachment", "page", "file", "own"])
export const ArtifactMeta = Schema.Struct({
  id: Id,
  kind: ArtifactKind,
  title: Schema.String,
  excerpt: Schema.String,
  ownerType: Schema.Literals(["person", "agent"]),
  ownerId: Id,
  chatId: Schema.NullOr(Id),
  projectId: Schema.NullOr(Id),
  source: ArtifactSource,
  currentVersion: Schema.Number,
  trashedAt: Schema.NullOr(Millis),
  hasThumb: Schema.Boolean,
  access: MyAccess,
  createdAt: Millis,
  updatedAt: Millis
}).annotate({ identifier: "ArtifactMeta" })
export type ArtifactMeta = typeof ArtifactMeta.Type

export const ArtifactsQuery = {
  q: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(200))),
  kind: Schema.optionalKey(ArtifactKind),
  owner: Schema.optionalKey(Id),
  chat: Schema.optionalKey(Id),
  project: Schema.optionalKey(Id),
  trashed: Schema.optionalKey(Schema.Literals(["1", "0"])),
  before: Schema.optionalKey(Schema.NumberFromString),
  limit: Schema.optionalKey(Schema.NumberFromString.check(Schema.isBetween({ minimum: 1, maximum: 200 })))
}
export const NewArtifact = Schema.Struct({
  kind: EditableKind,
  title: Schema.String.check(Schema.isTrimmed(), Schema.isMinLength(1), Schema.isMaxLength(200)),
  chatId: Schema.optionalKey(Id),
  projectId: Schema.optionalKey(Id)
}).annotate({ identifier: "NewArtifact" })

export const ArtifactVersion = Schema.Struct({
  n: Schema.Number,
  name: Schema.NullOr(Schema.String),
  contentType: Schema.String,
  size: Schema.Number,
  sha256: Schema.String,
  authorType: Schema.Literals(["person", "agent"]),
  authorId: Id,
  runId: Schema.NullOr(Id),
  createdAt: Millis
}).annotate({ identifier: "ArtifactVersion" })
export type ArtifactVersion = typeof ArtifactVersion.Type
/** The copy's title comes from the client (it is words the person reads, in their language); the original's title when absent. */
export const CopyTitle = Schema.Struct({ title: Schema.optionalKey(Schema.String.check(Schema.isTrimmed(), Schema.isMinLength(1), Schema.isMaxLength(300))) }) // the server keeps 200
export const VersionName = Schema.Struct({ name: Schema.NullOr(Schema.String.check(Schema.isTrimmed(), Schema.isMinLength(1), Schema.isMaxLength(100))) })

/** Sharing: a level per row (spec 044 Access). The creator and admins always edit and are not rows. */
export const ShareRow = Schema.Struct({ subject: Schema.Literals(["person", "agent"]), id: Id, level: Schema.Literals(["view", "edit"]) })
export const ArtifactShare = Schema.Struct({ workspace: AccessLevel, agents: AccessLevel, rows: Schema.Array(ShareRow).check(Schema.isMaxLength(200)) }).annotate({ identifier: "ArtifactShare" })
export type ArtifactShare = typeof ArtifactShare.Type

// Typed errors: the tag is the code a client reads (and an agent is told); the message never carries internals.
export class ArtifactViewOnly extends Schema.Error<ArtifactViewOnly>("zorel/ArtifactViewOnly")({ _tag: Schema.tag("artifact.view_only") }, { httpApiStatus: 403 }) {}
export class ArtifactSharingForbidden extends Schema.Error<ArtifactSharingForbidden>("zorel/ArtifactSharingForbidden")({ _tag: Schema.tag("artifact.sharing_forbidden") }, { httpApiStatus: 403 }) {}
export class ArtifactAccessInvalid extends Schema.Error<ArtifactAccessInvalid>("zorel/ArtifactAccessInvalid")({ _tag: Schema.tag("artifact.access_invalid"), message: Schema.String }, { httpApiStatus: 400 }) {}
export class ArtifactNotFound extends Schema.Error<ArtifactNotFound>("zorel/ArtifactNotFound")({ _tag: Schema.tag("artifact.not_found") }, { httpApiStatus: 404 }) {} // also what "not allowed" answers
export class ArtifactTooLarge extends Schema.Error<ArtifactTooLarge>("zorel/ArtifactTooLarge")({ _tag: Schema.tag("artifact.too_large"), max: Schema.Number }, { httpApiStatus: 413 }) {}

// A chat the person used for an artifact (plan 3.6), the last used first.
export const ArtifactChat = Schema.Struct({ chatId: Id, usedAt: Schema.Number }).annotate({ identifier: "ArtifactChat" })
export type ArtifactChat = typeof ArtifactChat.Type

const idParam = { id: Id }
const chatParams = Schema.Struct({ id: Schema.String, chatId: Schema.String })
const versionParams = Schema.Struct({ id: Schema.String, n: Schema.NumberFromString })
const missing = ArtifactNotFound

export const ArtifactsGroup = HttpApiGroup.make("artifacts")
  .add(HttpApiEndpoint.get("list", "/api/artifacts", { query: ArtifactsQuery, success: Schema.Array(ArtifactMeta), error: HttpApiError.BadRequest }))
  .add(HttpApiEndpoint.post("create", "/api/artifacts", { payload: NewArtifact, success: ArtifactMeta.pipe(HttpApiSchema.status(201)), error: [missing, ArtifactViewOnly] }))
  .add(HttpApiEndpoint.get("get", "/api/artifacts/:id", { params: idParam, success: ArtifactMeta, error: missing }))
  .add(HttpApiEndpoint.post("trash", "/api/artifacts/:id/trash", { params: idParam, success: ArtifactMeta, error: [missing, ArtifactViewOnly] }))
  .add(HttpApiEndpoint.post("restore", "/api/artifacts/:id/untrash", { params: idParam, success: ArtifactMeta, error: [missing, ArtifactViewOnly] }))
  .add(HttpApiEndpoint.delete("remove", "/api/artifacts/:id", { params: idParam, error: [missing, ArtifactViewOnly] }))
  .add(HttpApiEndpoint.get("versions", "/api/artifacts/:id/versions", { params: idParam, success: Schema.Array(ArtifactVersion), error: missing }))
  .add(HttpApiEndpoint.get("version", "/api/artifacts/:id/versions/:n", { params: versionParams, success: ArtifactVersion, error: missing }))
  .add(HttpApiEndpoint.post("restoreVersion", "/api/artifacts/:id/versions/:n/restore", { params: versionParams, success: ArtifactMeta, error: [missing, ArtifactViewOnly] }))
  .add(HttpApiEndpoint.put("nameVersion", "/api/artifacts/:id/versions/:n/name", { params: versionParams, payload: VersionName, success: ArtifactVersion, error: [missing, ArtifactViewOnly] }))
  .add(HttpApiEndpoint.post("copyVersion", "/api/artifacts/:id/versions/:n/copy", { params: versionParams, payload: CopyTitle, success: ArtifactMeta.pipe(HttpApiSchema.status(201)), error: [missing, ArtifactViewOnly] }))
  .add(HttpApiEndpoint.get("share", "/api/artifacts/:id/share", { params: idParam, success: ArtifactShare, error: missing }))
  .add(HttpApiEndpoint.get("chats", "/api/artifacts/:id/chats", { params: idParam, success: Schema.Array(ArtifactChat), error: missing }))
  .add(HttpApiEndpoint.put("useChat", "/api/artifacts/:id/chats/:chatId", { params: chatParams, success: Schema.Array(ArtifactChat), error: missing }))
  .add(HttpApiEndpoint.put("setShare", "/api/artifacts/:id/share", { params: idParam, payload: ArtifactShare, success: ArtifactShare, error: [missing, ArtifactSharingForbidden, ArtifactAccessInvalid] }))

// What an editor tells the shell about the person's selection, for "Pedir ao agente" and the chat panel: structured
// context for the turn, never pasted text.
export const SelectionContext = Schema.Struct({
  artifactId: Id,
  kind: ArtifactKind,
  version: Schema.Number,
  label: Schema.String.check(Schema.isMaxLength(200)), // "Plano de lançamento", "B2:D9", "Seleção"
  target: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(500))), // section id, A1 range, element aliases
  excerpt: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(4000)))
}).annotate({ identifier: "SelectionContext" })
export type SelectionContext = typeof SelectionContext.Type

// A context menu as data: the shared ContextMenu renders it, an editor builds it. `id` is what the editor acts on.
export type MenuEntry =
  | { readonly type: "item"; readonly id: string; readonly label: string; readonly shortcut?: string; readonly danger?: boolean; readonly disabled?: boolean }
  | { readonly type: "separator" }
  | { readonly type: "section"; readonly label: string }
