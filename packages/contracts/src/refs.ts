// References between artifacts (specs/044-artifacts/embedded-references.md): a board or a doc points at another artifact (or a
// part of it) and shows a preview. A reference stores an address, never content; the source decides access per viewer.
import { Schema } from "effect"

/** Where a reference points inside its artifact. A whole artifact is a reference with no target. */
export const RefTargetKind = Schema.Literals(["page", "section", "block", "frame"])
export const RefTarget = Schema.Struct({ kind: RefTargetKind, id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128)) })

/** `origin` absent = this server. Any other origin answers `unsupported_origin` until the remote transport exists. */
export const ArtifactRef = Schema.Struct({
  origin: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(256))),
  artifact: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128)),
  target: Schema.optionalKey(RefTarget),
  mode: Schema.Literals(["card", "live"]),
  v: Schema.optionalKey(Schema.Number.check(Schema.isInt()))
})
export type ArtifactRef = typeof ArtifactRef.Type

export const REF_STATES = ["ok", "denied", "not_found", "unreachable", "unsupported_origin"] as const
export const RefState = Schema.Literals(REF_STATES)
export type RefState = typeof RefState.Type

/** `denied` carries no title and no preview: nothing leaks to someone who may not read the source. */
export const ResolvedRef = Schema.Struct({
  ref: ArtifactRef,
  state: RefState,
  title: Schema.optionalKey(Schema.String),
  kind: Schema.optionalKey(Schema.String),
  version: Schema.optionalKey(Schema.Number),
  etag: Schema.optionalKey(Schema.String),
  updatedAt: Schema.optionalKey(Schema.Number),
  preview: Schema.optionalKey(Schema.Struct({ url: Schema.String, w: Schema.Number, h: Schema.Number })),
  inTrash: Schema.optionalKey(Schema.Boolean)
})
export type ResolvedRef = typeof ResolvedRef.Type

export const MAX_RESOLVE = 50
export const ResolveBody = Schema.Struct({ refs: Schema.Array(ArtifactRef).check(Schema.isMaxLength(MAX_RESOLVE)) })
export const ResolveAnswer = Schema.Struct({ refs: Schema.Array(ResolvedRef) })

/** Where an artifact is used (backlinks): one row per embedding artifact the reader may see. */
export const UsedIn = Schema.Struct({ artifact: Schema.String, title: Schema.String, kind: Schema.String })
export type UsedIn = typeof UsedIn.Type

export const RESOLVE_PATH = "/api/refs/resolve"
export const previewPath = (id: string, target?: { kind: string; id: string }, w = 480, v?: number): string =>
  `/api/artifacts/${id}/preview?w=${w}${target ? `&target=${target.kind}:${encodeURIComponent(target.id)}` : ""}${v === undefined ? "" : `&v=${v}`}`
