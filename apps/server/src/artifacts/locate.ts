// Where the bytes of an artifact are, by source (spec 044 Model): its own saved versions in the BlobStore, an
// attachment under <dataDir>/attachments, or a file of the chat's folder re-checked by real path on every read.
// Pages are text rows, not byte objects: no bytes route for them yet.
import { kindOfFile } from "@zorel/contracts/content-kind"
import { ArtifactNotFound } from "@zorel/contracts/artifacts"
import { Effect } from "effect"
import { existsSync, statSync } from "node:fs"
import { basename, resolve, sep } from "node:path"
import { rawPath } from "#server/workspace/fs-ops"
import type { BlobBody, ByteRange } from "./blob-store/blob-store"
import { type Deps, MAX_ARTIFACT_BYTES } from "./deps"
import type { ArtifactRow } from "./repo"

export interface Located {
  readonly contentType: string
  readonly size: number
  readonly etag: string
  readonly name: string
  readonly body: (range?: ByteRange) => Effect.Effect<BlobBody, ArtifactNotFound>
}

const missing = Effect.fail(new ArtifactNotFound())
const ofPath = (abs: string, contentType: string, name: string): Located => {
  const info = statSync(abs)
  // A file that is not ours has no hash; size and time change when its bytes do.
  return {
    contentType,
    size: info.size,
    etag: `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`,
    name,
    body: (range) => Effect.succeed(range ? Bun.file(abs).slice(range.start, range.end + 1) : Bun.file(abs))
  }
}

export const locate = (d: Deps, row: ArtifactRow, n?: number): Effect.Effect<Located, ArtifactNotFound> =>
  Effect.gen(function* () {
    if (row.source === "own") {
      const version = yield* d.store.artifactVersion(row.id, n ?? row.currentVersion)
      if (!version) return yield* missing
      return {
        contentType: version.contentType,
        size: version.size,
        etag: `"${version.sha256}"`,
        name: row.title,
        body: (range) => Effect.mapBoth(d.blobs.of(version.storage).get(version.blobKey, range), { onSuccess: (o) => o.body, onFailure: () => new ArtifactNotFound() })
      } satisfies Located
    }
    if (row.source === "attachment") {
      const a = yield* d.store.attachment(row.ref)
      const root = resolve(d.dataDir, "attachments") + sep
      if (!a || !resolve(a.path).startsWith(root) || !existsSync(a.path)) return yield* missing
      return ofPath(a.path, a.mime, a.name)
    }
    if (row.source === "file" && row.chatId) {
      const root = yield* d.chatRoot(row.chatId)
      if (root === undefined) return yield* missing
      const abs = yield* Effect.try(() => rawPath(root, row.ref, MAX_ARTIFACT_BYTES)).pipe(Effect.orElseSucceed(() => undefined))
      if (abs === undefined) return yield* missing
      return ofPath(abs, kindOfFile(row.ref).rule.mime, basename(row.ref))
    }
    return yield* missing
  })
