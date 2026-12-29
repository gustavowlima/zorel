// The routes that send a file's own bytes: an attachment the person uploaded, and a picture in a chat's folder for the
// phone. Both answer with a Content-Security-Policy that runs nothing, and nosniff, so a file can't act as a page here.
import { kindOfFile, type ContentKind } from "@zorel/contracts/content-kind"
import { Effect, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { existsSync, statSync } from "node:fs"
import { resolve, sep } from "node:path"
import { DataDir } from "#server/storage/data-dir"
import { Store } from "#server/db"
import { rawPath } from "./fs-ops"
import { parseRange, type ByteRange } from "./range"
import { readSheet } from "./sheet-read"
import { chatFolder } from "./workspace"

// No scripts, no requests out: a file is shown, never run.
const ATTACHMENT_CSP = "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'"
const INLINE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "application/pdf", "text/plain", "audio/mpeg", "audio/wav", "video/mp4", "video/webm"])
export const AttachmentFile = HttpRouter.add(
  "GET",
  "/api/attachments/:id",
  Effect.gen(function* () {
    const { id } = yield* HttpRouter.schemaPathParams(Schema.Struct({ id: Schema.String }))
    const a = yield* (yield* Store).attachment(id)
    const root = resolve(yield* DataDir, "attachments") + sep
    if (!a || !resolve(a.path).startsWith(root) || !existsSync(a.path)) return HttpServerResponse.empty({ status: 404 })
    // The type is what the uploader declared. Only passive types open as a page; anything else (HTML, SVG…) downloads
    // when opened, so a file can't run as a page on the API's own address (an <img> still shows an SVG, scripts off).
    // The CSP sandbox stops scripts even if a browser shows it anyway.
    const shown = INLINE_TYPES.has(a.mime)
    return yield* HttpServerResponse.file(a.path).pipe(
      Effect.map(
        HttpServerResponse.setHeaders({
          "content-type": a.mime,
          "content-disposition": `${shown ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(a.name)}`,
          "x-content-type-options": "nosniff",
          "content-security-policy": ATTACHMENT_CSP
        })
      )
    )
  }).pipe(Effect.orDie)
)


// Which kinds are sent as their own bytes: only passive ones. An SVG or a page can run script (`unsupported` / `html`
// in the content-kind table), so neither is sent. PDF joins with its viewer (spec 043 phase 4).
const RAW_KINDS: ReadonlySet<ContentKind> = new Set(["image", "audio", "video"])
const rangeResponse = (abs: string, size: number, range: ByteRange) =>
  range === "unsatisfiable"
    ? Effect.succeed(HttpServerResponse.empty({ status: 416, headers: { "content-range": `bytes */${size}` } }))
    : range
      ? HttpServerResponse.file(abs, { offset: range.start, bytesToRead: range.end - range.start + 1, status: 206 }).pipe(
          Effect.map(HttpServerResponse.setHeader("content-range", `bytes ${range.start}-${range.end}/${size}`))
        )
      : HttpServerResponse.file(abs)

// A file of the chat's folder as its own bytes (the phone's viewer, the Files panel's pictures and media). The kind and
// its size cap come from the content-kind table; Range requests let media seek. Who may see the chat is the guard's
// check, as for every route under /api/chats/:id.
export const RawFile = HttpRouter.add(
  "GET",
  "/api/chats/:id/file/raw",
  Effect.gen(function* () {
    const { id } = yield* HttpRouter.schemaPathParams(Schema.Struct({ id: Schema.String }))
    const request = yield* HttpServerRequest.HttpServerRequest
    const path = new URL(request.url, "http://x").searchParams.get("path") ?? ""
    const { kind, rule } = kindOfFile(path)
    if (!RAW_KINDS.has(kind)) return HttpServerResponse.empty({ status: 415 })
    const root = yield* chatFolder(id)
    if (root === undefined) return HttpServerResponse.empty({ status: 404 })
    const abs = yield* Effect.try(() => rawPath(root, path, rule.maxBytes)).pipe(Effect.orElseSucceed(() => undefined))
    if (!abs) return HttpServerResponse.empty({ status: 404 })
    const size = statSync(abs).size
    const response = yield* rangeResponse(abs, size, parseRange(request.headers.range, size))
    return HttpServerResponse.setHeaders(response, {
      "content-type": rule.mime,
      "accept-ranges": "bytes",
      "x-content-type-options": "nosniff",
      "content-security-policy": ATTACHMENT_CSP,
      "cache-control": "private, no-cache"
    })
  }).pipe(Effect.orDie)
)

// A csv or xlsx of the chat's folder, parsed here with caps into rows of text (spec 043 §3). A file that can't be read
// as a sheet is a 422 with no detail (the reason goes to the log).
export const SheetFile = HttpRouter.add(
  "GET",
  "/api/chats/:id/file/sheet",
  Effect.gen(function* () {
    const { id } = yield* HttpRouter.schemaPathParams(Schema.Struct({ id: Schema.String }))
    const path = new URL((yield* HttpServerRequest.HttpServerRequest).url, "http://x").searchParams.get("path") ?? ""
    const { kind, rule } = kindOfFile(path)
    if (kind !== "csv" && kind !== "sheet") return HttpServerResponse.empty({ status: 415 })
    const root = yield* chatFolder(id)
    if (root === undefined) return HttpServerResponse.empty({ status: 404 })
    const abs = yield* Effect.try(() => rawPath(root, path, rule.maxBytes)).pipe(Effect.orElseSucceed(() => undefined))
    if (!abs) return HttpServerResponse.empty({ status: 404 })
    const preview = yield* Effect.tryPromise(() => Bun.file(abs).bytes()).pipe(
      Effect.flatMap((bytes) => Effect.try(() => readSheet(bytes, kind))),
      Effect.tapError((error) => Effect.logWarning(`sheet preview failed: ${String(error)}`)),
      Effect.orElseSucceed(() => undefined)
    )
    return preview ? yield* HttpServerResponse.json(preview) : HttpServerResponse.empty({ status: 422 })
  }).pipe(Effect.orDie)
)
