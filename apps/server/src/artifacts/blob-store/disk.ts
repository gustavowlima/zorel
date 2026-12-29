// DiskBlobStore: <root>/<key>. Writes stream into a temp file inside the root (same volume, so `rename` is atomic),
// hashing while writing; a crash never leaves a half object under a real key. Reads hand out a file slice.
// Folders 0o700, files 0o600. The key-to-path function refuses anything that would leave the root.
import { createHash } from "node:crypto"
import { mkdirSync, readdirSync, statSync } from "node:fs"
import { open, rename, rm, unlink } from "node:fs/promises"
import { dirname, join, resolve, sep } from "node:path"
import { Effect, Exit, Layer, Stream } from "effect"
import { DataDir } from "#server/storage/data-dir"
import { BlobBadKey, BlobIo, BlobMismatch, BlobNotFound, BlobStore, type BlobStoreShape, BlobTooLarge, type BlobError, chunksOf, validKey } from "./blob-store"

const TMP = ".tmp"
// Windows refuses to rename over an existing file, with one of these.
const RENAME_BLOCKED = new Set(["EEXIST", "EPERM", "EACCES"])

const code = (e: unknown) => (e as { code?: string })?.code
const toIo = (e: unknown): BlobError => (e instanceof BlobTooLarge || e instanceof BlobMismatch ? e : code(e) === "ENOENT" ? new BlobNotFound() : new BlobIo({ message: code(e) ?? "io" }))
/** The thin edge to node:fs: a rejection becomes a typed blob error. */
const fs = <A>(call: () => Promise<A>): Effect.Effect<A, BlobError> => Effect.tryPromise({ try: call, catch: toIo })
/** Cleanup that must not hide the error that caused it: a failure is logged, not thrown. */
const quietly = (what: string, work: Effect.Effect<unknown, BlobError>) => Effect.catch(work, (e) => Effect.logWarning(`disk blob store: ${what} failed`, e))

export const diskBlobStore = (root: string): BlobStoreShape => {
  const base = resolve(root)
  mkdirSync(join(base, TMP), { recursive: true, mode: 0o700 }) // only makes the folders: no object is read or written here
  const pathOf = (key: string): Effect.Effect<string, BlobBadKey> => {
    if (!validKey(key)) return Effect.fail(new BlobBadKey())
    const path = resolve(base, ...key.split("/"))
    return path.startsWith(base + sep) ? Effect.succeed(path) : Effect.fail(new BlobBadKey())
  }

  // Windows refuses to rename over an existing file; objects are immutable, so a leftover is replaced, never merged.
  const place = (tmp: string, path: string) =>
    Effect.gen(function* () {
      yield* Effect.try({ try: () => mkdirSync(dirname(path), { recursive: true, mode: 0o700 }), catch: toIo })
      yield* fs(() => rename(tmp, path)).pipe(
        Effect.catchTag("BlobIo", (e) => (RENAME_BLOCKED.has(e.message) ? fs(() => unlink(path)).pipe(Effect.andThen(fs(() => rename(tmp, path)))) : Effect.fail(e)))
      )
    })

  const write = (path: string, body: ReadableStream<Uint8Array> | Uint8Array, o: Parameters<BlobStoreShape["put"]>[2]) => {
    const tmp = join(base, TMP, crypto.randomUUID())
    return Effect.acquireUseRelease(
      fs(() => open(tmp, "wx", 0o600)),
      (handle) =>
        Effect.gen(function* () {
          const hash = createHash("sha256")
          let size = 0
          yield* Stream.runForEach(chunksOf(body, toIo), (chunk) =>
            Effect.suspend(() => {
              size += chunk.byteLength
              if (size > o.maxBytes) return Effect.fail(new BlobTooLarge({ max: o.maxBytes }))
              hash.update(chunk)
              return fs(() => handle.write(chunk))
            })
          )
          yield* fs(() => handle.close()) // closed before the rename: Windows will not move an open file
          const sha256 = hash.digest("hex")
          if (o.size !== undefined && o.size !== size) return yield* new BlobMismatch({ what: "size" })
          if (o.sha256 !== undefined && o.sha256.toLowerCase() !== sha256) return yield* new BlobMismatch({ what: "sha256" })
          yield* place(tmp, path)
          return { size, sha256 }
        }),
      // A crash or a refusal never leaves a half object: the handle is closed (again, harmlessly) and a temp file that never became the object is removed.
      (handle, exit) => quietly("closing the temp file", fs(() => handle.close())).pipe(Effect.andThen(Exit.isFailure(exit) ? quietly("removing the temp file", fs(() => rm(tmp, { force: true }))) : Effect.void))
    )
  }

  const walk = (dir: string, prefix: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`]))

  return {
    put: (key, body, o) => Effect.flatMap(pathOf(key), (path) => write(path, body, o)),
    get: (key, range) =>
      Effect.flatMap(pathOf(key), (path) =>
        Effect.gen(function* () {
          const file = Bun.file(path)
          if (!(yield* fs(() => file.exists()))) return yield* new BlobNotFound()
          return { size: file.size, body: range ? file.slice(range.start, range.end + 1) : file }
        })
      ),
    head: (key) => Effect.flatMap(pathOf(key), (path) => Effect.try({ try: () => { const i = statSync(path); return { size: i.size, modifiedAt: Math.floor(i.mtimeMs) } }, catch: toIo })),
    delete: (key) => Effect.flatMap(pathOf(key), (path) => fs(() => rm(path, { force: true }))),
    list: (prefix) =>
      Effect.flatMap(prefix === "" ? Effect.succeed(base) : pathOf(prefix), (dir) =>
        Effect.try({ try: () => walk(dir, prefix === "" ? "" : `${prefix}/`).filter((k) => !k.startsWith(`${TMP}/`)), catch: (e) => (code(e) === "ENOENT" || code(e) === "ENOTDIR" ? new BlobIo({ message: "none" }) : toIo(e)) }).pipe(
          Effect.catchTag("BlobIo", (e) => (e.message === "none" ? Effect.succeed([]) : Effect.fail(e)))
        )
      )
  }
}

export const DiskBlobStore = (root: string) => Layer.sync(BlobStore, () => diskBlobStore(root))

/** The store under <dataDir>/artifacts (spec 044), from the server's data folder. */
export const DiskBlobStoreLive = Layer.effect(
  BlobStore,
  Effect.map(DataDir, (dir) => diskBlobStore(join(dir, "artifacts")))
)
