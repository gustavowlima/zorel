// The BlobStore contract (spec 044 "Storage"): bytes only, keyed by server-made ids. Objects are immutable (a new
// version is a new key). Every implementation (disk, S3) passes blob-store.contract.ts before it is registered.
import { Context, Data, Effect, Stream } from "effect"

export class BlobNotFound extends Data.TaggedError("BlobNotFound")<{}> {}
export class BlobBadKey extends Data.TaggedError("BlobBadKey")<{}> {}
export class BlobTooLarge extends Data.TaggedError("BlobTooLarge")<{ readonly max: number }> {}
/** The body did not match what the caller declared (size or sha256): nothing was stored. */
export class BlobMismatch extends Data.TaggedError("BlobMismatch")<{ readonly what: "size" | "sha256" }> {}
/** An I/O failure of the backend; `message` is only a short code (never an endpoint, a path or a credential). */
export class BlobIo extends Data.TaggedError("BlobIo")<{ readonly message: string }> {}
export type BlobError = BlobNotFound | BlobBadKey | BlobTooLarge | BlobMismatch | BlobIo

export interface PutOptions {
  readonly maxBytes: number
  /** Declared by the caller; a different count of bytes is refused. */
  readonly size?: number
  readonly sha256?: string
}
export interface Stored { readonly size: number; readonly sha256: string }
/**
 * Never an S3File itself: `new Response(s3file)` answers a redirect to a presigned URL, which would hand the endpoint and
 * a signature to the client. The S3 store therefore gives a stream.
 */
export type BlobBody = Blob | ReadableStream<Uint8Array>
export const streamOf = (b: BlobBody): ReadableStream<Uint8Array> => (b instanceof Blob ? b.stream() : b)
/** The body as a Blob (a stream is read to its end); the failure is the stream's, as a short code. */
export const blobOf = (b: BlobBody): Effect.Effect<Blob, BlobIo> =>
  b instanceof Blob ? Effect.succeed(b) : Effect.tryPromise({ try: () => new Response(b).blob(), catch: (e) => new BlobIo({ message: (e as { code?: string })?.code ?? "io" }) })
/** The body's bytes. */
export const bytesOf = (b: BlobBody): Effect.Effect<Uint8Array, BlobIo> =>
  Effect.flatMap(blobOf(b), (blob) => Effect.tryPromise({ try: async () => new Uint8Array(await blob.arrayBuffer()), catch: (e) => new BlobIo({ message: (e as { code?: string })?.code ?? "io" }) }))

/**
 * The chunks of an upload body. A stream's lock is released, not cancelled, when the reading stops early (a refused
 * body must still let the route answer); `onError` says what a failing stream becomes.
 */
export const chunksOf = <E>(body: ReadableStream<Uint8Array> | Uint8Array, onError: (e: unknown) => E): Stream.Stream<Uint8Array, E> =>
  body instanceof Uint8Array ? Stream.make(body) : Stream.fromReadableStream({ evaluate: () => body, onError, releaseLockOnEnd: true })
export interface ByteRange { readonly start: number; readonly end: number } // inclusive, already clamped to the object

export interface BlobStoreShape {
  put(key: string, body: ReadableStream<Uint8Array> | Uint8Array, options: PutOptions): Effect.Effect<Stored, BlobError>
  /** A body a Response can send without reading it all into memory: a file slice on disk, a stream from S3. */
  get(key: string, range?: ByteRange): Effect.Effect<{ readonly size: number; readonly body: BlobBody }, BlobError>
  /** `modifiedAt` (epoch ms) is what the reconciler's grace period reads. */
  head(key: string): Effect.Effect<{ readonly size: number; readonly modifiedAt: number }, BlobError>
  delete(key: string): Effect.Effect<void, BlobError>
  list(prefix: string): Effect.Effect<ReadonlyArray<string>, BlobError>
}

/** Where a saved version lives (`artifact_versions.storage`). */
export type Storage = "disk" | "s3"
/** The stores a server has: new objects go to `active()`, reads follow the version row's own `storage`. */
export interface Backends {
  readonly active: () => Storage
  /** The store for a backend; fails when it is not configured (an S3 version with no S3 settings). */
  readonly of: (storage: Storage) => BlobStoreShape
  readonly configured: (storage: Storage) => boolean
}
/** One store only (tests, and a server that never configured S3). */
export const singleBackend = (store: BlobStoreShape): Backends => ({ active: () => "disk", of: () => store, configured: (s) => s === "disk" })

export class BlobStore extends Context.Service<BlobStore, BlobStoreShape>()("BlobStore") {}

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*$/
/** Keys are `a/b/c` of safe segments: no empty parts, no dots-only parts, no separators of any system, no drive letters. */
export const validKey = (key: string): boolean => key.length > 0 && key.length <= 300 && key.split("/").every((s) => SEGMENT.test(s))
