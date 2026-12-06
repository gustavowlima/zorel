// Artifact storage and public links as the admin screens read them (spec 044 External S3, Public link). The routes are
// raw JSON routes of the server (artifacts/storage-routes.ts, link-routes.ts), not HttpApi; credentials never appear here.
import { Schema } from "effect"

export const StorageBackend = Schema.Literals(["disk", "s3"])
export type StorageBackend = typeof StorageBackend.Type

export const StorageStatus = Schema.Struct({
  active: StorageBackend,
  s3: Schema.NullOr(Schema.Struct({ endpoint: Schema.String, bucket: Schema.String, region: Schema.String, state: Schema.Literals(["untested", "tested", "failed"]) })),
  migration: Schema.Struct({ state: Schema.Literals(["idle", "running", "failed", "done"]), target: Schema.NullOr(StorageBackend), moved: Schema.Number, reason: Schema.NullOr(Schema.String) }),
  publicLinks: Schema.Boolean
})
export type StorageStatus = typeof StorageStatus.Type

export const S3Settings = Schema.Struct({ endpoint: Schema.String, bucket: Schema.String, region: Schema.optional(Schema.String), accessKeyId: Schema.String, secretAccessKey: Schema.String })
export type S3Settings = typeof S3Settings.Type

export const ArtifactLink = Schema.Struct({
  id: Schema.String,
  artifactId: Schema.String,
  version: Schema.NullOr(Schema.Number),
  expiresAt: Schema.NullOr(Schema.Number),
  hasPassword: Schema.Boolean,
  createdBy: Schema.String,
  createdAt: Schema.Number,
  revokedAt: Schema.NullOr(Schema.Number),
  uses: Schema.Number,
  lastUsedAt: Schema.NullOr(Schema.Number)
})
export type ArtifactLink = typeof ArtifactLink.Type
/** The token is in this answer once and nowhere else; `path` is where it opens, to join with the server's public address. */
export const CreatedLink = Schema.Struct({ link: ArtifactLink, token: Schema.String, path: Schema.String })
export type CreatedLink = typeof CreatedLink.Type
export const NewLink = Schema.Struct({ version: Schema.optional(Schema.Number), expiresAt: Schema.optional(Schema.Number), password: Schema.optional(Schema.String) })
export type NewLink = typeof NewLink.Type
