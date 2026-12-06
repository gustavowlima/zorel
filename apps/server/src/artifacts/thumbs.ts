// Image thumbnails (spec 044 D12): Bun.Image, pixel cap set explicitly, two decodes at a time, WebP. A derived cache
// under <dataDir>/thumbs (key = artifact + version + width), safe to delete.
import { ArtifactNotFound } from "@zorel/contracts/artifacts"
import { Effect, Semaphore } from "effect"
import { mkdirSync } from "node:fs"
import { join } from "node:path"

export const THUMB_WIDTHS = [96, 480, 960] as const
export type ThumbWidth = (typeof THUMB_WIDTHS)[number]
export const isThumbWidth = (w: number): w is ThumbWidth => (THUMB_WIDTHS as readonly number[]).includes(w)
const MAX_PIXELS = 64_000_000 // 64 MP, not Bun's ~268 MP default
// ponytail: one lock for the process; the cap of two decodes at a time is per server, not per person.
const decodes = Semaphore.makeUnsafe(2)

/** Bun's file and image APIs are the edge: each call is one step, and any failure is logged before it becomes "not an image we can show". */
const bun = <A>(call: () => Promise<A>) => Effect.tryPromise({ try: call, catch: (cause) => cause })

export const thumbnail = (dataDir: string, artifactId: string, version: number, width: ThumbWidth, source: () => Blob) =>
  decodes.withPermits(1)(
    Effect.gen(function* () {
      const dir = join(dataDir, "thumbs")
      yield* Effect.try(() => mkdirSync(dir, { recursive: true, mode: 0o700 }))
      const cached = Bun.file(join(dir, `${artifactId}-${version}-${width}.webp`))
      if (yield* bun(() => cached.exists())) return new Uint8Array(yield* bun(() => cached.arrayBuffer()))
      const bytes = yield* bun(() => new Bun.Image(source(), { maxPixels: MAX_PIXELS }).resize(width, width * 4, { fit: "inside" }).webp({ quality: 80 }).bytes())
      yield* bun(() => Bun.write(cached, bytes))
      return bytes
    }).pipe(
      Effect.tapError((cause) => Effect.logWarning(`thumbnail of ${artifactId} v${version} failed: ${String(cause)}`)),
      Effect.mapError(() => new ArtifactNotFound()) // not an image we can decode: the card falls back to its icon
    )
  )
