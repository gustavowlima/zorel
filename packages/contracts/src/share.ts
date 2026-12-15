// Who may open something (spec 044 Access): the levels, a share (a level for the workspace, one for agents, a row per person or
// agent) and its typed errors. Shared by artifacts and by folders, which inherit into what they hold.
import { Schema } from "effect"
import { HttpApiSchema } from "effect/http-api"
import { Id } from "./entities.ts"

// view < comment < edit: a commenter reads and adds comments but changes no content (specs/044-artifacts/comments.md).
export const AccessLevel = Schema.Literals(["none", "view", "comment", "edit"])
export type AccessLevel = typeof AccessLevel.Type

/** Sharing: a level per row (spec 044 Access). The creator and admins always edit and are not rows. */
export const ShareRow = Schema.Struct({ subject: Schema.Literals(["person", "agent"]), id: Id, level: Schema.Literals(["view", "comment", "edit"]) })
/** A level that reaches the artifact through a folder it is in (read-only in the artifact's share dialog). */
export const InheritedAccess = Schema.Struct({
  subject: Schema.Literals(["workspace", "agents", "person", "agent"]),
  id: Schema.optionalKey(Id),
  level: Schema.Literals(["view", "comment", "edit"]),
  folderId: Id,
  /** The folder's name, for "inherited from <folder>". */
  from: Schema.String
}).annotate({ identifier: "InheritedAccess" })
export type InheritedAccess = typeof InheritedAccess.Type
export const ArtifactShare = Schema.Struct({ workspace: AccessLevel, agents: AccessLevel, rows: Schema.Array(ShareRow).check(Schema.isMaxLength(200)), /** Filled by the server on read; ignored on write. */ inherited: Schema.optionalKey(Schema.Array(InheritedAccess)) }).annotate({ identifier: "ArtifactShare" })
export type ArtifactShare = typeof ArtifactShare.Type

export class ArtifactSharingForbidden extends Schema.Error<ArtifactSharingForbidden>("zorel/ArtifactSharingForbidden")({ _tag: Schema.tag("artifact.sharing_forbidden") }, { httpApiStatus: 403 }) {}
export class ArtifactAccessInvalid extends Schema.Error<ArtifactAccessInvalid>("zorel/ArtifactAccessInvalid")({ _tag: Schema.tag("artifact.access_invalid"), message: Schema.String }, { httpApiStatus: 400 }) {}
