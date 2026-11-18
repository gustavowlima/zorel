// The routes that send a file's own bytes: an attachment the person uploaded, and a picture in a chat's folder for the
// phone. Both answer with a Content-Security-Policy that runs nothing, and nosniff, so a file can't act as a page here.
import { pictureTypeOf } from "@zorel/contracts/files"
import { Effect, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { existsSync } from "node:fs"
import { resolve, sep } from "node:path"
import { DataDir } from "./chat.ts"
import { Store } from "./db.ts"
import { rawPath } from "./fs-ops.ts"
import { chatFolder } from "./workspace.ts"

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


// A picture in the chat's folder as its own bytes, for the phone's viewer. Only raster pictures: an SVG or a page can run
// script, so it is never sent here. Who may see the chat is the guard's check, as for every route under /api/chats/:id.
export const RawFile = HttpRouter.add(
  "GET",
  "/api/chats/:id/file/raw",
  Effect.gen(function* () {
    const { id } = yield* HttpRouter.schemaPathParams(Schema.Struct({ id: Schema.String }))
    const path = new URL((yield* HttpServerRequest.HttpServerRequest).url, "http://x").searchParams.get("path") ?? ""
    const type = pictureTypeOf(path)
    if (type === undefined) return HttpServerResponse.empty({ status: 415 })
    const root = yield* chatFolder(id)
    if (root === undefined) return HttpServerResponse.empty({ status: 404 })
    const abs = yield* Effect.try(() => rawPath(root, path)).pipe(Effect.orElseSucceed(() => undefined))
    if (!abs) return HttpServerResponse.empty({ status: 404 })
    return yield* HttpServerResponse.file(abs).pipe(
      Effect.map(
        HttpServerResponse.setHeaders({
          "content-type": type,
          "x-content-type-options": "nosniff",
          "content-security-policy": ATTACHMENT_CSP,
          "cache-control": "private, no-cache"
        })
      )
    )
  }).pipe(Effect.orDie)
)
