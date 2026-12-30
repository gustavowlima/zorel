import { Agenda } from "#server/agenda/agenda"
import { GOOGLE_CALLBACK, GoogleCalendar } from "#server/agenda/google"
import { finishSignIn, startedBy } from "#server/connectors/oauth"
import { LOCAL_ACTOR, People } from "#server/access/access"
import { MAX_ATTACHMENT_BYTES } from "@zorel/contracts"
import { ATTACHMENT_NAME_HEADER, type WorkspaceImport as WorkspaceImportState } from "@zorel/contracts/routes"
import { Effect, FileSystem, Layer, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { join } from "node:path"
import designTokens from "../../../../packages/ui/src/tokens.css" with { type: "text" }
import { DataDir, DbPath } from "#server/storage/data-dir"
import { Store } from "../db"
import { Secrets } from "../secrets"
import { Tools } from "#server/connectors/tools"
import { cancelImport, exportWorkspace, MAX_IMPORT_BYTES, pendingImport, stageImport } from "#server/storage/transfer"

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
  *{box-sizing:border-box;cursor:default}
  html{color-scheme:dark;background:var(--color-bg-frame)}
  body{margin:0;min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;padding:clamp(1.5rem,5vw,4rem) 1.25rem;color:var(--color-text);background:radial-gradient(ellipse 42rem 24rem at 50% 43%,var(--color-accent-faint),transparent);font:400 1rem/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
  main{width:min(100%,42rem);margin:auto;text-align:center;overflow-wrap:anywhere}
  .art{display:block;width:min(100%,27rem);height:auto;margin:0 auto clamp(1.25rem,3vh,2rem)}
  .brand{display:flex;align-items:center;justify-content:center;gap:.45rem;font-size:1.05rem;font-weight:600;letter-spacing:-.035em;color:var(--color-text-secondary)}
  .brand svg{width:1.65rem;height:1.65rem}
  h1{margin:.8rem auto 1rem;max-width:26ch;font-size:clamp(1.8rem,4.2vw,2.75rem);line-height:1.12;font-weight:600;letter-spacing:-.045em;text-wrap:balance}
  p{margin:0 auto;max-width:46ch;color:var(--color-text-secondary);text-wrap:pretty}
  .note{margin-top:1rem;font-size:var(--text-body);line-height:var(--leading-body);color:var(--color-text-muted)}
  button{display:block;width:min(100%,21rem);margin:1.75rem auto 0;min-height:var(--control-h-lg);font:inherit;font-weight:600;padding:.75rem 1.25rem;border:1px solid transparent;border-radius:var(--radius-menu);background:var(--color-primary);color:var(--color-on-primary);transition:background-color var(--dur-fast) ease-out}
  button:hover{background:var(--color-primary-hover)}
  button:focus-visible{outline:3px solid var(--color-accent-text);outline-offset:4px}
  @media (max-height:520px){.art{width:min(100%,18rem);margin-bottom:.75rem}body{padding-block:1.25rem}}
  @media (prefers-reduced-motion:reduce){button{transition:none}}
`

type PageState =
  | { kind: "plain" }
  | { kind: "confirm"; action: string; note: string; service: "calendar" | "plug" }
  | { kind: "connected" | "failed"; service: "calendar" | "plug" }

// The mark of apps/web/public/brand/logo.svg, in its own 112 box.
const zorelMark = `<path fill="#8fb9ff" d="M17 43C12 28 24 8 43 5C57 2 67 10 74 21L43 81C22 90 3 76 5 61C6 53 11 47 17 43Z"/><path fill="#2767d9" d="M20 57C20 34 43 20 70 20H79C96 20 106 33 106 49V55C106 71 96 81 81 84C77 94 66 98 52 98H43C34 98 27 102 23 104C21 105 20 103 20 100V93L21 90V62Z"/><path fill="#090f20" d="M20 61C20 45 32 35 48 35H69C83 35 92 44 92 57V62C92 74 84 81 72 81H48C35 81 26 86 20 94Z"/><g fill="#eee"><rect x="39.5" y="49" width="9" height="18" rx="4.5"/><rect x="62.5" y="49" width="9" height="18" rx="4.5"/></g>`

const serviceArt = {
  calendar: `<rect x="14" y="20" width="72" height="65" rx="13" fill="var(--color-illus-3)" stroke="var(--color-illus-line-2)" stroke-width="2"/>
    <path d="M15 42V33Q15 21 27 21H73Q85 21 85 33V42Z" fill="var(--color-brand-blue)"/>
    <path d="M32 14V28M68 14V28" stroke="var(--color-brand-soft)" stroke-width="6" stroke-linecap="round"/>
    <path d="M29 54H34M47 54H52M65 54H70M29 70H34M65 70H70" stroke="var(--color-illus-sheet)" stroke-width="6" stroke-linecap="round"/>
    <circle cx="50" cy="70" r="6" fill="var(--color-brand-soft)"/>`,
  plug: `<g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M50 68V77Q50 86 61 86H76" stroke="var(--color-illus-sheet)" stroke-width="7"/>
    <path d="M36 17V37M64 17V37" stroke="var(--color-brand-soft)" stroke-width="8"/>
    <path d="M24 37H76V45A26 26 0 0 1 24 45Z" fill="var(--color-illus-3)" stroke="var(--color-illus-sheet)" stroke-width="3"/>
    <path d="M21 37H79" stroke="var(--color-brand-blue)" stroke-width="8"/>
    </g>`
}

const artTile = (x: number, art: string) =>
  `<g transform="translate(${x} 39)">
    <rect y="6" width="100" height="100" rx="26" fill="var(--color-eye)" opacity=".6"/>
    <rect width="100" height="100" rx="26" fill="var(--color-bg-raised)" stroke="var(--color-illus-line-1)" stroke-width="1.5"/>
    <path d="M2 25Q2 2 26 2H74" fill="none" stroke="var(--color-illus-sheet)" opacity=".32" stroke-width="2"/>
    ${art}
  </g>`

const tileMark = `<g transform="translate(16 16) scale(.62)">${zorelMark}</g>`

function pageArt(state: PageState) {
  const wave = Array.from({ length: 17 }, (_, i) => {
    const t = i / 16
    if (state.kind === "failed" && i >= 6 && i <= 10) return ""
    if (state.kind === "confirm" && i >= 7 && i <= 9) return ""
    const x = 132 + i * 9
    return [-2, -1, 0, 1, 2].map((row) => {
      const y = 89 + Math.sin(t * Math.PI * 2) * 12 + row * (4 + 5 * Math.sin(t * Math.PI))
      const color = i < 6 ? "brand-violet" : i < 11 ? "brand-soft" : "brand-blue"
      return `<g opacity="${0.95 - Math.abs(row) * 0.3}"><circle cx="${x}" cy="${y}" r="${2.6 - Math.abs(row) * 0.45}" fill="var(--color-${color})"/></g>`
    }).join("")
  }).join("")
  const gap = state.kind === "failed"
    ? `<path d="M194 72L185 61M214 106L223 117M203 78L199 100" fill="none" stroke="var(--color-danger)" stroke-width="4" stroke-linecap="round"/>`
    : ""
  const art = state.kind === "plain"
    ? artTile(154, tileMark)
    : wave + gap + artTile(26, tileMark) + artTile(282, serviceArt[state.service])
  return `<svg class="art" viewBox="0 0 408 178" aria-hidden="true">${art}</svg>`
}

function page(title: string, message: string, status = 200, language: CallbackLanguage = "en", state: PageState = { kind: "plain" }) {
  const brand = state.kind === "plain"
    ? `<div class="brand">Zorel</div>`
    : `<div class="brand"><svg viewBox="0 0 112 112" aria-hidden="true">${zorelMark}</svg>Zorel</div>`
  const heading = `${pageArt(state)}${brand}<h1>${Bun.escapeHTML(title)}</h1><p>${Bun.escapeHTML(message.slice(0, 300))}</p>`
  const content = state.kind === "confirm"
    ? `<form method="post">${heading}<button type="submit">${Bun.escapeHTML(state.action)}</button><p class="note">${Bun.escapeHTML(state.note)}</p></form>`
    : heading
  return HttpServerResponse.text(
    `<!doctype html><html lang="${Bun.escapeHTML(language)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${Bun.escapeHTML(title)} · Zorel</title><style>${PAGE_STYLE}</style></head><body><main>${content}</main></body></html>`,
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
      const serviceIcon = google ? "calendar" : "plug"
      const failedPage = () => page(copy.failed, copy.retry, 400, language, { kind: "failed", service: serviceIcon })
      if (!code || !state) return failedPage()
      const person = yield* startedBy(state)
      if (person && !(yield* People).exists(person)) return failedPage()
      if (req.method === "GET" && person && person !== LOCAL_ACTOR.id) {
        const name = (yield* People).name?.(person) ?? (language === "pt-BR" ? "quem iniciou a conexão" : "the person who started the connection")
        return page(google ? copy.googleTitle : copy.title, copy.account(service, name), 200, language, {
          kind: "confirm",
          note: copy.cancel,
          action: google ? copy.googleConfirm : copy.confirm,
          service: serviceIcon
        })
      }
      return yield* run(state, code).pipe(
        Effect.map(() => page(google ? copy.googleConnected : copy.connected, google ? copy.googleReturn : copy.return, 200, language, { kind: "connected", service: serviceIcon })),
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
