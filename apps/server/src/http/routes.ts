import { Agenda } from "../agenda.ts"
import { GOOGLE_CALLBACK, GoogleCalendar } from "../google.ts"
import { finishSignIn, startedBy } from "../oauth.ts"
import { LOCAL_ACTOR, People } from "../access.ts"
import { MAX_ATTACHMENT_BYTES } from "@zorel/contracts"
import { ATTACHMENT_NAME_HEADER, type WorkspaceImport as WorkspaceImportState } from "@zorel/contracts/routes"
import { Effect, FileSystem, Layer, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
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
    const fs = yield* FileSystem.FileSystem
    const path = join(dir, id)
    // The file and its row go together: leaving halfway, or a row that fails, must not leave a file nothing names.
    const saved = fs.makeDirectory(dir, { recursive: true }).pipe(
      Effect.andThen(fs.writeFile(path, body)),
      Effect.andThen(store.addAttachment({ id, chatId, name, mime, size: body.length, path })),
      Effect.onError(() => Effect.ignore(fs.remove(path, { force: true })))
    )
    return HttpServerResponse.jsonUnsafe(yield* Effect.uninterruptible(saved))
  }).pipe(Effect.catchTag("SchemaError", () => Effect.succeed(HttpServerResponse.jsonUnsafe({ error: "bad_request" }, { status: 400 }))), Effect.orDie)
)

// Moving the workspace (transfer.ts): export downloads one .tar.gz; import checks an upload and leaves it pending for
// the next start (GET says whether one is pending; DELETE drops it).
export const WorkspaceExport = HttpRouter.add(
  "GET",
  "/api/workspace/export",
  Effect.gen(function* () {
    const [dbPath, dataDir] = [yield* DbPath, yield* DataDir]
    const bytes = yield* exportWorkspace(dbPath, dataDir).pipe(Effect.catchTag("ExportTooLarge", () => Effect.succeed(undefined)))
    if (!bytes) return HttpServerResponse.jsonUnsafe({ error: "too_large" }, { status: 413 })
    const name = `zorel-workspace-${new Date().toISOString().slice(0, 10)}.tar.gz`
    return HttpServerResponse.uint8Array(bytes, { contentType: "application/gzip", headers: { "content-disposition": `attachment; filename="${name}"` } })
  }).pipe(Effect.orDie)
)

export const WorkspaceImport = HttpRouter.add(
  "*",
  "/api/workspace/import",
  Effect.gen(function* () {
    const req = yield* HttpServerRequest.HttpServerRequest
    const dataDir = yield* DataDir
    if (req.method === "GET") return HttpServerResponse.jsonUnsafe({ pending: yield* pendingImport(dataDir) } satisfies WorkspaceImportState)
    if (req.method === "DELETE") return yield* cancelImport(dataDir).pipe(Effect.as(HttpServerResponse.empty({ status: 204 })))
    if (req.method !== "POST") return HttpServerResponse.empty({ status: 405 })
    if (Number(req.headers["content-length"] ?? 0) > MAX_IMPORT_BYTES) return HttpServerResponse.jsonUnsafe({ error: "too_large" }, { status: 413 })
    const body = new Uint8Array(yield* req.arrayBuffer)
    return yield* stageImport(body, dataDir).pipe(
      Effect.map((counts) => HttpServerResponse.jsonUnsafe({ pending: true, ...counts } satisfies WorkspaceImportState)),
      Effect.catchTag("NotAnExport", (e) => Effect.as(Effect.logWarning("workspace import refused", String(e.cause ?? e)), HttpServerResponse.jsonUnsafe({ error: "not_an_export" }, { status: 400 })))
    )
  }).pipe(Effect.orDie)
)

// Connectors (oauth.ts): the service sends the person back here after they allow Zorel. Its error text is escaped.
export const page = (title: string, text: string, status = 200, close = true) =>
  HttpServerResponse.text(
    `<!doctype html><meta charset="utf-8"><title>Zorel</title><body style="font:15px system-ui;background:#111;color:#eee;display:grid;place-items:center;height:90vh;margin:0"><div style="text-align:center"><h1 style="font-size:20px;font-weight:600">${Bun.escapeHTML(title)}</h1><p style="opacity:.7">${Bun.escapeHTML(text.slice(0, 300))}</p></div>${close ? "<script>setTimeout(()=>window.close(),1500)</script>" : ""}`,
    { status, contentType: "text/html; charset=utf-8" }
  )

// Who agreed at the service may not be who started the sign-in (a link sent to a colleague): the person in front of the
// page is told whose Zorel the account goes to, and nothing is exchanged before they say yes. Never framed.
const confirmPage = (service: string, name: string) =>
  HttpServerResponse.text(
    `<!doctype html><meta charset="utf-8"><title>Zorel</title><body style="font:15px system-ui;background:#111;color:#eee;display:grid;place-items:center;height:90vh;margin:0"><form method="post" style="text-align:center;max-width:420px"><h1 style="font-size:20px;font-weight:600">Connect to ${Bun.escapeHTML(name)}'s Zorel?</h1><p style="opacity:.7">${Bun.escapeHTML(name)} and their agents will use the account you just approved at ${Bun.escapeHTML(service)}. If you are not ${Bun.escapeHTML(name)}, close this page.</p><button style="font:inherit;font-weight:600;padding:10px 18px;border:0;border-radius:10px;background:#eee;color:#111;cursor:pointer">I am ${Bun.escapeHTML(name)}, connect</button></form>`,
    { contentType: "text/html; charset=utf-8", headers: { "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'", "x-frame-options": "DENY", "cache-control": "no-store", "referrer-policy": "same-origin" } } // not no-referrer: the form would then post with no Origin, which the guard refuses
  )

// Shared by both callbacks: the page for an error, a missing code, the question, or the finished sign-in. `startedBy`:
// the person whose sign-in a state is (undefined: expired or made up, which `run` says).
export const callbackPage = <R, R2>(path: `/${string}`, service: string, startedBy: (state: string) => Effect.Effect<string | undefined, never, R2>, run: (state: string, code: string) => Effect.Effect<unknown, { readonly message: string }, R>) =>
  HttpRouter.add(
    "*",
    path,
    Effect.gen(function* () {
      const req = yield* HttpServerRequest.HttpServerRequest
      if (req.method !== "GET" && req.method !== "POST") return HttpServerResponse.empty({ status: 405 })
      const q = new URL(req.url, "http://x").searchParams
      const code = q.get("code")
      const state = q.get("state")
      if (!code || !state) return page("Not connected", q.get("error_description") ?? q.get("error") ?? `${service[0]!.toUpperCase()}${service.slice(1)} didn't send a sign-in code.`, 400)
      const person = yield* startedBy(state)
      if (req.method === "GET" && person && person !== LOCAL_ACTOR.id) return confirmPage(service, (yield* People).name?.(person) ?? "someone")
      return yield* run(state, code).pipe(
        Effect.map(() => page("Connected", "You can close this tab and go back to Zorel.")),
        Effect.catch((e) => Effect.logWarning("oauth callback failed", e).pipe(Effect.as(page("Not connected", e.message, 400))))
      )
    })
  )

export const OAuthCallback = callbackPage("/api/oauth/callback", "the service", (state) => Effect.sync(() => startedBy(state)), (state, code) =>
  Effect.gen(function* () {
    const store = yield* Store
    const secrets = yield* Secrets
    const { hub } = yield* Tools
    return yield* finishSignIn(secrets, state, code, (id) => Effect.map(store.mcpServer(id), (s) => s?.url ?? undefined)).pipe(
      Effect.tap(({ serverId, personId }) => hub.close(serverId, personId))
    )
  })
)

// Spec 032: Google sends the person back here after they allow Zorel's own Google sign-in (google.ts).
export const GoogleCallback = Layer.unwrap(
  Effect.map(Effect.all([GoogleCalendar, Agenda]), ([google, agenda]) =>
    callbackPage(GOOGLE_CALLBACK, "Google", (state) => Effect.sync(() => google.startedBy(state)), (state, code) => Effect.flatMap(google.finish(state, code), ({ personId }) => agenda.forget(personId)))
  )
)

// A team server has no web app: people use the Zorel app, with the server's address and a code.
export const AppOnly = HttpRouter.add("GET", "/*", (req) =>
  Effect.succeed(
    new URL(req.url, "http://x").pathname.startsWith("/api/")
      ? HttpServerResponse.jsonUnsafe({ error: "not_found" }, { status: 404 })
      : page("This is a Zorel server", "Open the Zorel app, choose Add a server and type this address with the code you were given.", 200, false)
  )
)
