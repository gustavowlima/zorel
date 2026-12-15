// The preview of an artifact or a part of it (spec 044 embedded references). Access is decided on every call by the same
// ArtifactReader the artifact routes use; only then is a cached image served. Cache: (artifact, version, target, width), bounded,
// in memory, so a new version simply is a new key.
import type { ArtifactMeta } from "@zorel/contracts/artifacts"
import { Effect } from "effect"
import { createHash } from "node:crypto"
import { bytesOf } from "../blob-store/blob-store.ts"
import type { ArtifactReaderShape, Principal } from "../service.ts"
import { lru } from "./lru.ts"
import { READS_BYTES, type Rendered, render, type Target } from "./render.ts"

/** Why nothing is shown. The resolver tells the viewer by it; the preview route answers every one with a bare 404. */
export type GoneWhy = "unreadable" | "trashed" | "version" | "target"
export class PreviewGone { readonly _tag = "PreviewGone"; constructor(readonly why: GoneWhy) {} }

export interface Shown {
  readonly meta: ArtifactMeta
  /** The version drawn: the pinned one, or the current. */
  readonly version: number
  readonly etag: string
  readonly image: Rendered
}
export interface ShowOptions { readonly target?: Target | undefined; readonly w: number; readonly v?: number | undefined }

/** Past this a saved version is not read for a preview: the card stands in. */
export const MAX_PREVIEW_BYTES = 8 * 1024 * 1024
const CACHE_ENTRIES = 300

const targetKey = (t?: Target) => (t ? `${t.kind}:${t.id}` : "")
/** Stable across processes: the same artifact, version, target and title always give the same value (a rename changes a card). */
export const etagOf = (meta: Pick<ArtifactMeta, "id" | "title">, version: number, target?: Target): string =>
  createHash("sha256").update(`${meta.id}\0${version}\0${targetKey(target)}\0${meta.title}`).digest("hex").slice(0, 24)

export type PreviewReader = Pick<ArtifactReaderShape, "get" | "open" | "version">

export const makePreviews = (reader: PreviewReader, entries = CACHE_ENTRIES) => {
  const cache = lru<Rendered>(entries)

  // The saved bytes of what is drawn: empty for a never-saved artifact, null when they cannot be read.
  const bytesFor = (who: Principal, meta: ArtifactMeta, v: number | undefined): Effect.Effect<Uint8Array | null> =>
    !READS_BYTES(meta.kind) || (v === undefined && meta.currentVersion === 0)
      ? Effect.succeed(new Uint8Array())
      : reader.open(who, meta.id, v).pipe(
          Effect.flatMap((file) => (file.size > MAX_PREVIEW_BYTES ? Effect.succeed(null) : Effect.flatMap(file.body(), bytesOf))),
          Effect.orElseSucceed(() => null)
        )

  const show = (who: Principal, id: string, o: ShowOptions): Effect.Effect<Shown, PreviewGone> =>
    Effect.gen(function* () {
      const meta = yield* reader.get(who, id).pipe(Effect.mapError(() => new PreviewGone("unreadable")))
      if (meta.trashedAt !== null) return yield* Effect.fail(new PreviewGone("trashed"))
      if (o.v !== undefined) yield* reader.version(who, id, o.v).pipe(Effect.mapError(() => new PreviewGone("version")))
      const version = o.v ?? meta.currentVersion
      const etag = etagOf(meta, version, o.target)
      const key = `${etag}|${o.w}`
      const hit = cache.get(key)
      if (hit) return { meta, version, etag, image: hit }
      const bytes = yield* bytesFor(who, meta, o.v)
      const image = render({ kind: meta.kind, title: meta.title, bytes, target: o.target, w: o.w })
      if (!image) return yield* Effect.fail(new PreviewGone("target"))
      cache.set(key, image)
      return { meta, version, etag, image }
    })

  return { show }
}
export type Previews = ReturnType<typeof makePreviews>
