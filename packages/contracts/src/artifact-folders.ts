// Folders of the Artefatos screen (spec 044, "Folders"): a tree an artifact is filed in. A folder has its own access (a level for
// the workspace, one for agents, a row per person or agent; by default only its creator) and what is inside it inherits it, in
// addition to its own sharing. ArtifactService stays the one gate of every artifact. Not found also answers "not allowed".
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api"
import { Id, Millis } from "./entities.ts"
import { AccessLevel, ArtifactAccessInvalid, ArtifactShare, ArtifactSharingForbidden } from "./share.ts"

/** The deepest a tree may go: a folder at the root has depth 1. */
export const MAX_FOLDER_DEPTH = 8
export const FolderName = Schema.String.check(Schema.isTrimmed(), Schema.isMinLength(1), Schema.isMaxLength(80))

export const ArtifactFolder = Schema.Struct({
  id: Id,
  name: Schema.String,
  /** null: at the root. */
  parentId: Schema.NullOr(Id),
  createdBy: Id,
  /** The caller may rename, move, share and delete it (its creator or an admin). */
  canManage: Schema.Boolean,
  /** What the caller reaches in it: "none" is a folder seen only because of something inside it (restricted; its name stays visible). */
  access: AccessLevel,
  /** Direct children (artifacts and subfolders) the caller can read; only the list fills it, and never for a restricted folder. */
  count: Schema.optionalKey(Schema.Number),
  /** Shared beyond its creator (a workspace or agents level, or a row for someone else); only the list fills it. */
  shared: Schema.optionalKey(Schema.Boolean),
  createdAt: Millis,
  updatedAt: Millis
}).annotate({ identifier: "ArtifactFolder" })
export type ArtifactFolder = typeof ArtifactFolder.Type

/** A new folder; `share` absent means private to its creator. */
export const NewFolder = Schema.Struct({ name: FolderName, parentId: Schema.NullOr(Id), share: Schema.optionalKey(ArtifactShare) }).annotate({ identifier: "NewFolder" })
export const FolderRename = Schema.Struct({ name: FolderName })
/** `confirm`: the person saw who gains access (see FolderWidens) and agreed. */
export const FolderMove = Schema.Struct({ parentId: Schema.NullOr(Id), confirm: Schema.optionalKey(Schema.Boolean) })
/** Where an artifact is filed: a folder id, or null for the root. */
export const ArtifactMove = Schema.Struct({ folderId: Schema.NullOr(Id), confirm: Schema.optionalKey(Schema.Boolean) })

/** Someone who would read what is moved, and does not today. */
export const AccessGain = Schema.Struct({ subject: Schema.Literals(["workspace", "agents", "person", "agent"]), id: Schema.optionalKey(Id), level: Schema.Literals(["view", "comment", "edit"]) }).annotate({ identifier: "AccessGain" })
export type AccessGain = typeof AccessGain.Type

export class FolderNotFound extends Schema.Error<FolderNotFound>("zorel/FolderNotFound")({ _tag: Schema.tag("folder.not_found") }, { httpApiStatus: 404 }) {}
export class FolderNameTaken extends Schema.Error<FolderNameTaken>("zorel/FolderNameTaken")({ _tag: Schema.tag("folder.name_taken") }, { httpApiStatus: 409 }) {}
export class FolderDepthExceeded extends Schema.Error<FolderDepthExceeded>("zorel/FolderDepthExceeded")({ _tag: Schema.tag("folder.depth_exceeded"), max: Schema.Number }, { httpApiStatus: 400 }) {}
export class FolderCycle extends Schema.Error<FolderCycle>("zorel/FolderCycle")({ _tag: Schema.tag("folder.cycle") }, { httpApiStatus: 400 }) {}
/** The move would let people or agents read what they cannot today: asked again with `confirm`, by a person, it goes through. */
export class FolderWidens extends Schema.Error<FolderWidens>("zorel/FolderWidens")({ _tag: Schema.tag("folder.widens"), gains: Schema.Array(AccessGain) }, { httpApiStatus: 409 }) {}

const idParam = { id: Id }
const missing = FolderNotFound

export const ArtifactFoldersGroup = HttpApiGroup.make("artifactFolders")
  .add(HttpApiEndpoint.get("list", "/api/artifact-folders", { success: Schema.Array(ArtifactFolder) }))
  .add(HttpApiEndpoint.post("create", "/api/artifact-folders", { payload: NewFolder, success: ArtifactFolder.pipe(HttpApiSchema.status(201)), error: [missing, FolderNameTaken, FolderDepthExceeded, ArtifactAccessInvalid] }))
  .add(HttpApiEndpoint.put("rename", "/api/artifact-folders/:id/name", { params: idParam, payload: FolderRename, success: ArtifactFolder, error: [missing, FolderNameTaken] }))
  .add(HttpApiEndpoint.put("move", "/api/artifact-folders/:id/parent", { params: idParam, payload: FolderMove, success: ArtifactFolder, error: [missing, FolderNameTaken, FolderDepthExceeded, FolderCycle, FolderWidens] }))
  .add(HttpApiEndpoint.get("share", "/api/artifact-folders/:id/share", { params: idParam, success: ArtifactShare, error: missing }))
  .add(HttpApiEndpoint.put("setShare", "/api/artifact-folders/:id/share", { params: idParam, payload: ArtifactShare, success: ArtifactShare, error: [missing, ArtifactSharingForbidden, ArtifactAccessInvalid] }))
  .add(HttpApiEndpoint.delete("remove", "/api/artifact-folders/:id", { params: idParam, error: missing }))
