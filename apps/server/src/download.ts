// What the installs read from the internet: a release's listing and its file, checked against the hash its source publishes.
import { Data, type Duration, Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest, type HttpClientResponse } from "effect/http"

export class DownloadFailed extends Data.TaggedError("DownloadFailed")<{ readonly message: string }> {}

const because = (e: { readonly message: string }) => new DownloadFailed({ message: e.message })

const get = <A, E extends { readonly message: string }>(request: HttpClientRequest.HttpClientRequest, limit: Duration.Input, read: (r: HttpClientResponse.HttpClientResponse) => Effect.Effect<A, E>): Effect.Effect<A, DownloadFailed, HttpClient.HttpClient> =>
  HttpClient.execute(request).pipe(
    Effect.flatMap((r) => (r.status < 300 ? Effect.mapError(read(r), because) : Effect.fail(because({ message: `HTTP ${r.status} for ${request.url}` })))),
    Effect.timeout(limit),
    Effect.mapError(because)
  )

export const fetchBytes = (url: string, limit: Duration.Input) => Effect.map(get(HttpClientRequest.get(url), limit, (r) => r.arrayBuffer), (b) => new Uint8Array(b))
export const fetchText = (url: string) => get(HttpClientRequest.get(url), "30 seconds", (r) => r.text)
export const fetchJson = <A>(url: string, shape: Schema.Codec<A, unknown>) => get(HttpClientRequest.acceptJson(HttpClientRequest.get(url)), "30 seconds", (r) => Effect.flatMap(r.json, Schema.decodeUnknownEffect(shape)))

export interface Hash {
  readonly algo: "sha512" | "sha256"
  readonly hex: string
}
export const matches = (bytes: Uint8Array, hash: Hash) => new Bun.CryptoHasher(hash.algo).update(bytes).digest("hex") === hash.hex

/** Unpacks a tar.gz (Bun's own reader: no system tar needed, Windows included). */
export const unpack = (archive: Uint8Array, into: string) => Effect.tryPromise({ try: () => new Bun.Archive(archive).extract(into), catch: (e) => new DownloadFailed({ message: e instanceof Error ? e.message : String(e) }) })
