import { Agenda } from "../agenda"
import { GOOGLE_CALLBACK, GoogleCalendar } from "../google"
import { finishSignIn, startedBy } from "../oauth"
import { LOCAL_ACTOR, People } from "../access"
import { MAX_ATTACHMENT_BYTES } from "@zorel/contracts"
import { ATTACHMENT_NAME_HEADER, type WorkspaceImport as WorkspaceImportState } from "@zorel/contracts/routes"
import { Effect, FileSystem, Layer, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { join } from "node:path"
import authTheme from "../../../../packages/ui/src/auth-theme.css" with { type: "text" }
import designTokens from "../../../../packages/ui/src/tokens.css" with { type: "text" }
import calendarArtFile from "./calendar-connection.webp" with { type: "file" }
import { DataDir, DbPath } from "../chat"
import { Store } from "../db"
import { Secrets } from "../secrets"
import { Tools } from "../tools"
import { cancelImport, exportWorkspace, MAX_IMPORT_BYTES, pendingImport, stageImport } from "../transfer"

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

const CALLBACK_COPY = {
  en: {
    title: "Finish connecting your account",
    googleTitle: "Finish connecting Google Calendar",
    account: (service: string, name: string) => `You authorized access at ${service}. Confirm to finish connecting it to ${name}’s Zorel account.`,
    cancel: "If you didn’t start this connection, close this tab.",
    confirm: "Connect account",
    googleConfirm: "Connect Google Calendar",
    connected: "Account connected",
    googleConnected: "Google Calendar connected",
    return: "You can close this tab and return to Zorel.",
    googleReturn: "You can close this tab and return to Agenda in Zorel.",
    failed: "Connection incomplete",
    retry: "Return to Zorel and start the connection again."
  },
  "pt-BR": {
    title: "Conclua a conexão da conta",
    googleTitle: "Conclua a conexão com o Google Calendar",
    account: (service: string, name: string) => `Você autorizou o acesso ${service === "the service" ? "no serviço" : `em ${service}`}. Confirme para concluir a conexão com a conta de ${name} no Zorel.`,
    cancel: "Feche esta aba se você não iniciou a conexão.",
    confirm: "Conectar conta",
    googleConfirm: "Conectar Google Calendar",
    connected: "Conta conectada",
    googleConnected: "Google Calendar conectado",
    return: "Você já pode fechar esta aba e voltar ao Zorel.",
    googleReturn: "Você já pode fechar esta aba e voltar à Agenda do Zorel.",
    failed: "Conexão incompleta",
    retry: "Volte ao Zorel e inicie a conexão novamente."
  }
} as const

type CallbackLanguage = keyof typeof CALLBACK_COPY

const callbackLanguage = (accept: string | undefined): CallbackLanguage =>
  /^pt(?:[-;,]|$)/i.test(accept?.trim() ?? "") ? "pt-BR" : "en"

// Standalone pages use the same CSS variables as Tailwind's web build.
const standaloneTokens = designTokens.replace(/@theme\s*\{[^}]*\}/, "").replace("@theme static", ":root")

const PAGE_STYLE = `
${standaloneTokens}
${authTheme}
  body{margin:0;min-height:100vh;min-height:100svh;display:grid;place-items:center;background-color:var(--color-bg-frame);color:var(--color-text);font:400 var(--text-body)/var(--leading-body) system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
  main{box-sizing:border-box;width:min(var(--dialog-w-md),calc(100% - 2rem));margin:1rem 0;padding:clamp(1.25rem,5vw,2rem);border:1px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-bg-surface);overflow-wrap:anywhere;text-align:center}
  h1{margin:.65rem auto .85rem;max-width:23ch;font-size:var(--text-headline);line-height:var(--leading-headline);font-weight:600;letter-spacing:-.025em;text-wrap:balance}
  p{margin:0 auto;max-width:44ch;color:var(--color-text-muted)}
  small{font-size:var(--text-label);font-weight:600;color:var(--color-accent-text)}
  .illustration{display:block;width:min(100%,19rem);height:8rem;margin:0 auto 1.15rem;object-fit:contain}
  .status{display:grid;place-items:center;width:3.25rem;height:3.25rem;margin:0 auto 1.15rem;border-radius:50%;font-size:var(--text-metric);font-weight:600}
  .connected{color:var(--color-success);background:var(--color-success-soft)}
  .failed{color:var(--color-danger);background:var(--color-danger-soft)}
  .note{margin-top:.85rem;font-size:var(--text-small);line-height:var(--leading-small)}
  button{box-sizing:border-box;width:100%;margin-top:1.35rem;min-height:var(--control-h-lg);font:inherit;font-weight:500;padding:.65rem 1rem;border:0;border-radius:var(--radius-control);background:var(--color-accent);color:var(--color-on-accent);cursor:pointer;transition:background-color var(--dur-fast) ease-out}
  button:hover{background:var(--color-accent-hover)}
  button:focus-visible{outline:2px solid var(--color-border-focus);outline-offset:3px}
  @media (prefers-reduced-motion: reduce){button{transition:none}}
`

// The bundled file also works in the standalone server, without a web build.
const calendarArt = Bun.file(calendarArtFile).arrayBuffer().then((bytes) => `data:image/webp;base64,${Buffer.from(bytes).toString("base64")}`)

type PageState =
  | { kind: "plain" }
  | { kind: "confirm"; action: string; note: string; illustration?: string }
  | { kind: "connected" | "failed" }

function page(title: string, message: string, status = 200, language: CallbackLanguage = "en", state: PageState = { kind: "plain" }) {
  const visual = state.kind === "confirm" && state.illustration
    ? `<img class="illustration" src="${state.illustration}" alt="" width="304" height="128">`
    : state.kind === "connected" || state.kind === "failed"
      ? `<span class="status ${state.kind}" aria-hidden="true">${state.kind === "connected" ? "✓" : "!"}</span>`
      : ""
  const heading = `${visual}<small>Zorel</small><h1>${Bun.escapeHTML(title)}</h1><p>${Bun.escapeHTML(message.slice(0, 300))}</p>`
  const content = state.kind === "confirm"
    ? `<form method="post">${heading}<button type="submit">${Bun.escapeHTML(state.action)}</button><p class="note">${Bun.escapeHTML(state.note)}</p></form>`
    : heading
  return HttpServerResponse.text(
    `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${Bun.escapeHTML(title)} · Zorel</title><style>${PAGE_STYLE}</style></head><body class="zr-auth zr-screen-canvas"><main>${content}</main></body></html>`,
    { status, contentType: "text/html; charset=utf-8", headers: {
      "content-security-policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
      "x-frame-options": "DENY",
      "cache-control": "no-store",
      "referrer-policy": "same-origin" // The guard requires the form's Origin.
    } }
  )
}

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
      const language = callbackLanguage(req.headers["accept-language"])
      const copy = CALLBACK_COPY[language]
      const google = path === GOOGLE_CALLBACK
      const failedPage = () => page(copy.failed, copy.retry, 400, language, { kind: "failed" })
      if (!code || !state) return failedPage()
      const person = yield* startedBy(state)
      if (person && !(yield* People).exists(person)) return failedPage()
      if (req.method === "GET" && person && person !== LOCAL_ACTOR.id) {
        const name = (yield* People).name?.(person) ?? (language === "pt-BR" ? "quem iniciou a conexão" : "the person who started the connection")
        return page(google ? copy.googleTitle : copy.title, copy.account(service, name), 200, language, {
          kind: "confirm",
          note: copy.cancel,
          action: google ? copy.googleConfirm : copy.confirm,
          ...(google && { illustration: yield* Effect.promise(() => calendarArt) })
        })
      }
      return yield* run(state, code).pipe(
        Effect.map(() => page(google ? copy.googleConnected : copy.connected, google ? copy.googleReturn : copy.return, 200, language, { kind: "connected" })),
        Effect.catch((e) => Effect.logWarning("oauth callback failed", e).pipe(Effect.as(failedPage())))
      )
    })
  )

export const OAuthCallback = callbackPage("/api/oauth/callback", "the service", (state) => Effect.sync(() => startedBy(state)), (state, code) =>
  Effect.gen(function* () {
    const store = yield* Store
    const secrets = yield* Secrets
    const { hub } = yield* Tools
    return yield* finishSignIn(secrets, state, code, (id) => Effect.map(store.unscopedMcpServer(id), (s) => s?.url ?? undefined)).pipe(
      Effect.tap(({ serverId, personId }) => hub.close(serverId, personId))
    )
  })
)

// Spec 032: Google sends the person back here after they allow Zorel's own Google sign-in (google.ts).
export const GoogleCallback = Layer.unwrap(
  Effect.map(Effect.all([GoogleCalendar, Agenda]), ([google, agenda]) =>
    callbackPage(GOOGLE_CALLBACK, "Google", (state) => Effect.sync(() => google.startedBy(state)), (state, code) => Effect.flatMap(google.finish(state, code), ({ personId }) => agenda.refresh(personId)))
  )
)

// A team server has no web app: people use the Zorel app, with the server's address and a code.
export const AppOnly = HttpRouter.add("GET", "/*", (req) =>
  Effect.succeed(
    new URL(req.url, "http://x").pathname.startsWith("/api/")
      ? HttpServerResponse.jsonUnsafe({ error: "not_found" }, { status: 404 })
      : page("This is a Zorel server", "Open the Zorel app, choose Add a server and type this address with the code you were given.")
  )
)
