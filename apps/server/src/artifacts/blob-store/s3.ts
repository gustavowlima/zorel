// S3BlobStore (spec 044 External S3): any S3-compatible endpoint through Bun's own S3Client, so no SDK is added.
// Objects are immutable like on disk. Writes go through the Bun writer (multipart above 5 MiB, 3 retries, bounded
// queue) while the bytes are hashed here; a refused body is deleted again. Errors never carry the endpoint or a key
// of the credentials: the reason is only a short code.
import { createHash } from "node:crypto"
import { S3Client } from "bun"
import { Effect, Stream } from "effect"
import { BlobBadKey, BlobIo, BlobMismatch, BlobNotFound, type BlobError, type BlobStoreShape, BlobTooLarge, chunksOf, validKey } from "./blob-store.ts"

export interface S3Config {
  readonly endpoint: string
  readonly bucket: string
  readonly region?: string | undefined
  readonly accessKeyId: string
  readonly secretAccessKey: string
}

const PART = 5 * 1024 * 1024
const code = (e: unknown) => (e as { code?: string })?.code
const toIo = (e: unknown): BlobError =>
  e instanceof BlobTooLarge || e instanceof BlobMismatch || e instanceof BlobNotFound ? e : ["NoSuchKey", "NotFound"].includes(code(e) ?? "") ? new BlobNotFound() : new BlobIo({ message: code(e) ?? "io" })
/** The thin edge to Bun's S3Client: a rejection becomes a typed blob error carrying only a short code. */
const s3 = <A>(call: () => Promise<A>): Effect.Effect<A, BlobError> => Effect.tryPromise({ try: call, catch: toIo })
/** Cleanup that must not hide the error that caused it: a failure is logged, not thrown. */
const quietly = (what: string, work: Effect.Effect<unknown, BlobError>) => Effect.catch(work, (e) => Effect.logWarning(`s3 blob store: ${what} failed`, e))

export const s3BlobStore = (cfg: S3Config): BlobStoreShape => {
  const client = new S3Client({ endpoint: cfg.endpoint, bucket: cfg.bucket, accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, region: cfg.region ?? "us-east-1" })
  const keyed = <A>(key: string, f: (key: string) => Effect.Effect<A, BlobError>): Effect.Effect<A, BlobError> => (validKey(key) ? f(key) : Effect.fail(new BlobBadKey()))

  const write = (key: string, body: ReadableStream<Uint8Array> | Uint8Array, o: Parameters<BlobStoreShape["put"]>[2]) =>
    Effect.gen(function* () {
      const writer = client.file(key).writer({ retry: 3, queueSize: 4, partSize: PART })
      const hash = createHash("sha256")
      let size = 0
      let pending = 0
      return yield* Effect.gen(function* () {
        yield* Stream.runForEach(chunksOf(body, toIo), (chunk) =>
          Effect.gen(function* () {
            size += chunk.byteLength
            if (size > o.maxBytes) return yield* new BlobTooLarge({ max: o.maxBytes })
            if (o.size !== undefined && size > o.size) return yield* new BlobMismatch({ what: "size" })
            hash.update(chunk)
            yield* Effect.try({ try: () => writer.write(chunk), catch: toIo })
            pending += chunk.byteLength
            if (pending >= PART) {
              yield* s3(async () => writer.flush()) // the part upload is the back-pressure
              pending = 0
            }
          })
        )
        const sha256 = hash.digest("hex")
        if (o.size !== undefined && o.size !== size) return yield* new BlobMismatch({ what: "size" })
        if (o.sha256 !== undefined && o.sha256.toLowerCase() !== sha256) return yield* new BlobMismatch({ what: "sha256" })
        yield* s3(async () => writer.end())
        return { size, sha256 }
      }).pipe(
        // ponytail: Bun's writer has no abort, so what was sent is closed and then deleted; a failed multipart upload may
        // leave parts the service's own lifecycle rule (AbortIncompleteMultipartUpload) should clean.
        Effect.onError(() => quietly("closing the writer", s3(async () => writer.end())).pipe(Effect.andThen(quietly("deleting the refused object", s3(() => client.delete(key))))))
      )
    })

  return {
    put: (key, body, o) => keyed(key, (k) => write(k, body, o)),
    get: (key, range) =>
      keyed(key, (k) =>
        s3(async () => {
          const file = client.file(k)
          const { size } = await file.stat() // a missing key is NoSuchKey here, before any body is promised
          return { size, body: (range ? file.slice(range.start, range.end + 1) : file).stream() }
        })
      ),
    head: (key) =>
      keyed(key, (k) =>
        s3(async () => {
          const stat = await client.file(k).stat()
          return { size: stat.size, modifiedAt: stat.lastModified.getTime() }
        })
      ),
    delete: (key) => keyed(key, (k) => s3(() => client.delete(k))),
    list: (prefix) => {
      if (prefix !== "" && !validKey(prefix)) return Effect.fail(new BlobBadKey())
      return Effect.gen(function* () {
        const keys: string[] = []
        let token: string | undefined
        do {
          const page = yield* s3(() => client.list({ prefix: prefix === "" ? "" : `${prefix}/`, maxKeys: 1000, ...(token !== undefined && { continuationToken: token }) }))
          for (const c of page.contents ?? []) keys.push(c.key)
          token = page.isTruncated ? page.nextContinuationToken : undefined
        } while (token !== undefined)
        return keys
      })
    }
  }
}
