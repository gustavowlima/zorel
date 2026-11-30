import { GOOGLE_CALLBACK, googleFor } from "../google.ts"
import { finishSignIn } from "../oauth.ts"
import { MAX_ATTACHMENT_BYTES } from "@zorel/contracts"
import { ATTACHMENT_NAME_HEADER, type WorkspaceImport as WorkspaceImportState } from "@zorel/contracts/routes"
import { Effect, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { DataDir, DbPath } from "../chat.ts"
import { Store } from "../db.ts"
import { Secrets } from "../secrets.ts"
import { Tools } from "../tools.ts"
import { cancelImport, exportWorkspace, MAX_IMPORT_BYTES, pendingImport, stageImport } from "../transfer.ts"

// Attachments (ARCHITECTURE §12): raw body upload, outside HttpApi like the RPC route. The file goes to
// <dataDir>/attachments/<chat>/<id>; the name travels in x-file-name (URI-encoded).
export const AttachmentUpload = HttpRouter.add(
  "POST",
  "/api/chats/:id/attachments",
  Effect.gen(function* () {
    const { id: chatId } = yield* HttpRouter.schemaPathParams(Schema.Struct({ id: Schema.String }))
    const req = yield* HttpServerRequest.HttpServerRequest
    const store = yield* Store
    const dataDir = yield* DataDir
    if (!(yield* store.chat(chatId))) return HttpServerResponse.jsonUnsafe({ error: "chat_not_found" }, { status: 404 })
    const declared = Number(req.headers["content-length"] ?? 0)
    if (declared > MAX_ATTACHMENT_BYTES) return HttpServerResponse.jsonUnsafe({ error: "too_large" }, { status: 413 })
    const body = new Uint8Array(yield* req.arrayBuffer)
    if (!body.length || body.length > MAX_ATTACHMENT_BYTES) return HttpServerResponse.jsonUnsafe({ error: body.length ? "too_large" : "empty" }, { status: body.length ? 413 : 400 })
    const name = decodeURIComponent(req.headers[ATTACHMENT_NAME_HEADER] ?? "file").replace(/[/\\]/g, "_").slice(0, 200) || "file"
    const mime = (req.headers["content-type"] ?? "application/octet-stream").split(";")[0]!.trim().slice(0, 100)
    const id = crypto.randomUUID()
    const dir = join(dataDir, "attachments", chatId)
    mkdirSync(dir, { recursive: true })
    yield* Effect.promise(() => Bun.write(join(dir, id), body))
    return HttpServerResponse.jsonUnsafe(yield* store.addAttachment({ id, chatId, name, mime, size: body.length, path: join(dir, id) }))
  }).pipe(Effect.catchTag("SchemaError", () => Effect.succeed(HttpServerResponse.jsonUnsafe({ error: "bad_request" }, { status: 400 }))), Effect.orDie)
)

// Moving the workspace (transfer.ts): export downloads one .tar.gz; import checks an upload and leaves it pending for
// the next start (GET says whether one is pending; DELETE drops it).
export const WorkspaceExport = HttpRouter.add(
  "GET",
  "/api/workspace/export",
  Effect.gen(function* () {
    const [dbPath, dataDir] = [yield* DbPath, yield* DataDir]
    const bytes = yield* Effect.promise(() => exportWorkspace(dbPath, dataDir))
    const name = `zorel-workspace-${new Date().toISOString().slice(0, 10)}.tar.gz`
    return HttpServerResponse.uint8Array(bytes, { contentType: "application/gzip", headers: { "content-disposition": `attachment; filename="${name}"` } })
  })
)

export const WorkspaceImport = HttpRouter.add(
  "*",
  "/api/workspace/import",
  Effect.gen(function* () {
    const req = yield* HttpServerRequest.HttpServerRequest
    const dataDir = yield* DataDir
    if (req.method === "GET") return HttpServerResponse.jsonUnsafe({ pending: pendingImport(dataDir) } satisfies WorkspaceImportState)
    if (req.method === "DELETE") return yield* Effect.sync(() => cancelImport(dataDir)).pipe(Effect.as(HttpServerResponse.empty({ status: 204 })))
    if (req.method !== "POST") return HttpServerResponse.empty({ status: 405 })
    if (Number(req.headers["content-length"] ?? 0) > MAX_IMPORT_BYTES) return HttpServerResponse.jsonUnsafe({ error: "too_large" }, { status: 413 })
    const body = new Uint8Array(yield* req.arrayBuffer)
    return yield* Effect.tryPromise(() => stageImport(body, dataDir)).pipe(
      Effect.map((counts) => HttpServerResponse.jsonUnsafe({ pending: true, ...counts } satisfies WorkspaceImportState)),
      Effect.catch((e) => Effect.as(Effect.logWarning("workspace import refused", String(e.cause ?? e)), HttpServerResponse.jsonUnsafe({ error: "not_an_export" }, { status: 400 })))
    )
  }).pipe(Effect.orDie)
)

// Connectors (oauth.ts): the service sends the person back here after they allow Zorel. Its error text is escaped.
export const page = (title: string, text: string, status = 200, close = true) =>
  HttpServerResponse.text(
    `<!doctype html><meta charset="utf-8"><title>Zorel</title><body style="font:15px system-ui;background:#111;color:#eee;display:grid;place-items:center;height:90vh;margin:0"><div style="text-align:center"><h1 style="font-size:20px;font-weight:600">${Bun.escapeHTML(title)}</h1><p style="opacity:.7">${Bun.escapeHTML(text.slice(0, 300))}</p></div>${close ? "<script>setTimeout(()=>window.close(),1500)</script>" : ""}`,
    { status, contentType: "text/html; charset=utf-8" }
  )

// Shared by both callbacks: the page for an error, a missing code, or the finished sign-in.
export const callbackPage = <R>(path: `/${string}`, service: string, run: (state: string, code: string) => Effect.Effect<unknown, { readonly cause?: unknown }, R>) =>
  HttpRouter.add(
    "GET",
    path,
    Effect.gen(function* () {
      const req = yield* HttpServerRequest.HttpServerRequest
      const q = new URL(req.url, "http://x").searchParams
      const code = q.get("code")
      const state = q.get("state")
      if (!code || !state) return page("Not connected", q.get("error_description") ?? q.get("error") ?? `${service} didn't send a sign-in code.`, 400)
      return yield* run(state, code).pipe(
        Effect.map(() => page("Connected", "You can close this tab and go back to Zorel.")),
        Effect.catch((e) => Effect.logWarning("oauth callback failed", e).pipe(Effect.as(page("Not connected", e.cause instanceof Error ? e.cause.message : "Sign-in failed.", 400))))
      )
    })
  )

export const OAuthCallback = callbackPage("/api/oauth/callback", "The service", (state, code) =>
  Effect.gen(function* () {
    const store = yield* Store
    const secrets = yield* Secrets
    const { hub } = yield* Tools
    return yield* Effect.tryPromise(() => finishSignIn(secrets, state, code, (id) => Effect.runPromise(store.mcpServer(id)).then((s) => s?.url ?? undefined))).pipe(
      Effect.tap(({ serverId, personId }) => Effect.promise(() => hub.close(serverId, personId)))
    )
  })
)

// Spec 032: Google sends the person back here after they allow Zorel's own Google sign-in (google.ts).
export const GoogleCallback = callbackPage(GOOGLE_CALLBACK, "Google", (state, code) =>
  Effect.gen(function* () {
    const google = googleFor(yield* Secrets)
    return yield* Effect.tryPromise(() => google.finish(state, code))
  })
)

// A team server has no web app: people use the Zorel app, with the server's address and a code.
export const AppOnly = HttpRouter.add("GET", "/*", (req) =>
  Effect.succeed(
    new URL(req.url, "http://x").pathname.startsWith("/api/")
      ? HttpServerResponse.jsonUnsafe({ error: "not_found" }, { status: 404 })
      : page("This is a Zorel server", "Open the Zorel app, choose Add a server and type this address with the code you were given.", 200, false)
  )
)
