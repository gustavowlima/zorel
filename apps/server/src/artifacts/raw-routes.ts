// The byte routes of artifacts, outside HttpApi like the chat attachments: upload (streamed, size-capped, hashed while
// written), bytes (Range, ETag, nosniff, CSP sandbox) and thumbnails. Access is the service's; not allowed is a 404.
import { ATTACHMENT_NAME_HEADER } from "@zorel/contracts/routes"
import { Effect, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { MAX_ARTIFACT_BYTES } from "./deps"
import { personOf } from "./person"
import { parseRange } from "./range"
import type { ArtifactReaderShape, ArtifactWriterShape, Opened } from "./service"

// No scripts, no requests out: a file is shown, never run. `sandbox` also stops a page opened by address.
const CSP = "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'"
const SAFE_HEADERS = { "x-content-type-options": "nosniff", "content-security-policy": CSP, "referrer-policy": "no-referrer", "cache-control": "private, no-cache" } as const
// Only passive types open as a page; anything else (HTML, SVG, ...) downloads when opened.
const INLINE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "application/pdf", "text/plain", "audio/mpeg", "audio/wav", "video/mp4", "video/webm"])

// The typed artifact errors as a status (the tag is what a client reads; never an internal).
const STATUS: Readonly<Record<string, number>> = {
  "artifact.view_only": 403, "artifact.sharing_forbidden": 403, "artifact.access_invalid": 400, "artifact.not_found": 404, "artifact.too_large": 413, "folder.not_found": 404
}
const failed = (e: { readonly _tag: string; readonly max?: number }) => HttpServerResponse.jsonUnsafe({ error: e._tag, ...(e.max !== undefined && { max: e.max }) }, { status: STATUS[e._tag] ?? 400 })
const idOnly = Schema.Struct({ id: Schema.String })
const notFound = () => HttpServerResponse.empty({ status: 404 })

// The services are handed in (built once with the layer), so a route needs nothing from the request's context.
export const artifactUpload = (writer: ArtifactWriterShape) =>
  HttpRouter.add(
  "POST",
  "/api/artifacts/upload",
  Effect.gen(function* () {
    const req = yield* HttpServerRequest.HttpServerRequest
    const url = new URL(req.url, "http://x")
    const declared = req.headers["content-length"] === undefined ? undefined : Number(req.headers["content-length"])
    if (declared !== undefined && (!Number.isFinite(declared) || declared < 0)) return HttpServerResponse.jsonUnsafe({ error: "bad_request" }, { status: 400 })
    if (declared !== undefined && declared > MAX_ARTIFACT_BYTES) return failed({ _tag: "artifact.too_large", max: MAX_ARTIFACT_BYTES })
    const body = (req.source as Request).body
    if (!body || declared === 0) return HttpServerResponse.jsonUnsafe({ error: "empty" }, { status: 400 })
    const name = decodeURIComponent(req.headers[ATTACHMENT_NAME_HEADER] ?? "file").replace(/[/\\]/g, "_").slice(0, 200) || "file"
    const contentType = (req.headers["content-type"] ?? "application/octet-stream").split(";")[0]!.trim().slice(0, 100)
    const q = (k: string) => url.searchParams.get(k) || undefined
    const [title, chatId, projectId, folderId, parentId] = [q("title"), q("chat"), q("project"), q("folder"), q("parent")]
    const done = yield* Effect.flatMap(personOf, (who) =>
      writer.upload(who, { name, contentType, body, ...(declared !== undefined && { declaredSize: declared }), ...(title && { title }), ...(chatId && { chatId }), ...(projectId && { projectId }), ...(folderId && { folderId }), ...(parentId && { parentId }) })
    ).pipe(Effect.match({ onSuccess: (meta) => HttpServerResponse.jsonUnsafe(meta, { status: 201 }), onFailure: failed }))
    return done
  }).pipe(Effect.orDie)
)

/** The response for opened bytes: Range, ETag and the safe headers. Shared by the member route and the public link route. */
export const sendOpened = (file: Opened, req: HttpServerRequest.HttpServerRequest, more: Readonly<Record<string, string>> = {}) =>
  Effect.gen(function* () {
    const shown = INLINE_TYPES.has(file.contentType)
    const headers: Record<string, string> = {
      ...SAFE_HEADERS, ...more, "content-type": file.contentType, etag: file.etag, "accept-ranges": "bytes",
      "content-disposition": `${shown ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name)}`
    }
    if (req.headers["if-none-match"] === file.etag) return HttpServerResponse.fromWeb(new Response(null, { status: 304, headers }))
    const range = parseRange(req.headers.range, file.size)
    if (range.kind === "unsatisfiable") return HttpServerResponse.fromWeb(new Response(null, { status: 416, headers: { ...headers, "content-range": `bytes */${file.size}` } }))
    const partial = range.kind === "partial" ? range : undefined
    const blob = yield* file.body(partial).pipe(Effect.option)
    if (blob._tag === "None") return notFound()
    const length = partial ? partial.end - partial.start + 1 : file.size
    const extra = partial ? { "content-range": `bytes ${partial.start}-${partial.end}/${file.size}` } : {}
    return HttpServerResponse.fromWeb(new Response(blob.value, { status: partial ? 206 : 200, headers: { ...headers, ...extra, "content-length": String(length) } }))

  })

export const artifactBytes = (reader: ArtifactReaderShape) =>
  HttpRouter.add(
  "GET",
  "/api/artifacts/:id/bytes",
  Effect.gen(function* () {
    const { id } = yield* HttpRouter.schemaPathParams(idOnly)
    const req = yield* HttpServerRequest.HttpServerRequest
    const v = new URL(req.url, "http://x").searchParams.get("v")
    const opened = yield* Effect.flatMap(personOf, (who) => reader.open(who, id, v === null ? undefined : Number(v))).pipe(Effect.option)
    if (opened._tag === "None") return notFound()
    return yield* sendOpened(opened.value, req)
  }).pipe(Effect.orDie)
)

export const artifactThumb = (reader: ArtifactReaderShape) =>
  HttpRouter.add(
  "GET",
  "/api/artifacts/:id/thumb",
  Effect.gen(function* () {
    const { id } = yield* HttpRouter.schemaPathParams(idOnly)
    const req = yield* HttpServerRequest.HttpServerRequest
    const width = Number(new URL(req.url, "http://x").searchParams.get("w") ?? 480)
    const bytes = yield* Effect.flatMap(personOf, (who) => reader.thumb(who, id, width)).pipe(Effect.option)
    if (bytes._tag === "None") return notFound()
    return HttpServerResponse.uint8Array(bytes.value, { contentType: "image/webp", headers: { ...SAFE_HEADERS, "cache-control": "private, max-age=3600" } })
  }).pipe(Effect.orDie)
)
