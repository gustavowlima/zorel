import { BunHttpServer, BunRuntime, BunServices } from "@effect/platform-bun"
import { Api } from "@zorel/contracts"
import { SESSION_HEADER } from "@zorel/contracts/session"
import { Effect, Layer } from "effect"
import { FetchHttpClient, HttpRouter } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { randomBytes } from "node:crypto"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { DataDir, DbPath } from "./storage/data-dir"
import { Store } from "./db"
import { PAGES_DIR } from "./memory/page-files"
import { PageSync } from "./memory/page-sync"
import { Engines } from "./engines"
import { dbPathIn, defaultDataDir } from "./storage/db-location"
import { fileVault, forgetInKeychain, Secrets } from "./secrets"
import { applyPendingReset, ResetRoutes, sweepReset } from "./storage/reset"
import { AUTH_SECRET, hasOwner, makeAuth, migrateAuth } from "./server-mode/auth"
import { type ServerMode, serverModeFrom } from "./server-mode/server-mode"
import { directoryOf, serverRoutes } from "./server-mode/server-routes"
import { SERVER_KEY, serverIdentity } from "./devices/devices"
import { PHONE_PORT, RELAY_URL } from "./devices/relay-address"
import { Phones } from "./devices/relay-start"
import { PhoneRoutes } from "./devices/phone-routes"
import { addCliDirsToPath } from "./cli/index"
import { Computers } from "./computer/computer"
import { TelegramChannel } from "./telegram/telegram"
import { WhatsAppChannel } from "./whatsapp/handover"
import { WhatsApp } from "./whatsapp/numbers"
import { WhatsAppRoutes } from "./whatsapp/routes"
import { Accounts } from "./accounts/accounts"
import { Actor, People } from "./access/access"
import { Audit } from "./access/audit"
import { Connections, revokeOf } from "./connectors/connections"
import { LoggerLive } from "./lib/observability"
import { Runtime } from "./runtime"
import { RoutineScheduler } from "./routines/routines"
import { Tools } from "./connectors/tools"
import { Agenda } from "./agenda/agenda"
import { AgendaGroup } from "./agenda/agenda-routes"
import { GoogleCalendar } from "./agenda/google"
import { ArtifactsRoutes } from "./artifacts/routes"
import { SuggestionRunner, SuggestionsGroup } from "./suggestions/suggestions"
import { Pricing } from "./accounts/pricing"
import { Workspace } from "./workspace/workspace"
import { AttachmentFile, RawFile, SheetFile } from "./workspace/file-routes"
import { applyPendingImport } from "./storage/transfer"
import { TerminalSocket } from "./workspace/terminals"
import { BrowserPicture, BrowserService, BrowserSocket } from "./browser/browser"
import { MeetingAccountBrowser } from "./meetings/account-browser"
import { Projects } from "./http/projects"
import { Agents } from "./http/agents"
import { Chats } from "./http/chats"
import { Memories } from "./http/memories"
import { ToolsGroup } from "./http/tools"
import { VaultRoutes } from "./vault/vault"
import { ProgramsRoutes } from "./programs/tokens"
import { AccountsGroup } from "./http/accounts"
import { Settings } from "./http/settings"
import { RpcRoute } from "./http/rpc"
import { Git } from "./git/git"
import { AttachmentUpload, WorkspaceExport, WorkspaceImport, OAuthCallback, GoogleCallback, AppOnly } from "./http/routes"
import { SESSION, Changes, LocalOnly } from "./http/guard"
import { PagesGroup } from "./http/pages"
import { MeetingBotLive, MeetingsRoutes } from "./meetings/routes"
import { MeetingRunner } from "./meetings/runner"
import { MeetingBot } from "./meetings/bot"
import { WorkspaceGroup } from "./http/workspace"
import { TasksGroup } from "./http/tasks"
import { WebPush, webPush } from "./devices/web-push"
import { RoutinesGroup } from "./http/routines"
export { isLocalRequest, SESSION } from "./http/guard"
export { keepsAnAgent } from "./http/agents"

// `server`: server mode's guard and routes (server-routes.ts) in place of the local guard (LocalOnly). `phones`: this
// computer's phone link, which only start() runs.
export const AppLive = (server?: ReturnType<typeof serverRoutes<Agenda | MeetingBot | Store | Secrets | Runtime | Tools | WhatsApp>>, phones: Layer.Layer<Phones, never, Store> = Phones.off) =>
  Layer.mergeAll(
    server ?? LocalOnly,
    Changes,
    // The scheduler provides RoutineFibers to the routines' routes (they run flows in the scheduler's scope).
    Layer.provideMerge(HttpApiBuilder.layer(Api).pipe(Layer.provide([Projects, Agents, Chats, Memories, ToolsGroup, VaultRoutes, ProgramsRoutes, WhatsAppRoutes, AccountsGroup, Settings, RoutinesGroup, TasksGroup, SuggestionsGroup, AgendaGroup, PagesGroup, WorkspaceGroup, ArtifactsRoutes, MeetingsRoutes])), RoutineScheduler),
    SuggestionRunner,
    TelegramChannel,
    WhatsAppChannel,
    RpcRoute,
    AttachmentUpload,
    AttachmentFile,
    RawFile,
    SheetFile,
    WorkspaceExport,
    WorkspaceImport,
    OAuthCallback,
    GoogleCallback,
    TerminalSocket,
    BrowserSocket,
    BrowserPicture,
    MeetingAccountBrowser,
    ...(server && !server.ui ? [AppOnly] : []),
    // Settings › Phone on this computer: the phone link's code and phones (phone-routes.ts); Settings › Storage › Reset
    // Zorel (reset.ts). Desktop mode only: a server doesn't have these routes.
    ...(server ? [] : [PhoneRoutes, ResetRoutes])
  ).pipe(Layer.provide([phones, MeetingBotLive, MeetingRunner.live, Git.layer, Computers.layer, GoogleCalendar.layer, Agenda.layer, BunServices.layer, FetchHttpClient.layer]))

// Services with real dependencies (system keychain). Tests build their own with Secrets.memory.
export const services = (dbPath: string, dataDir: string, secrets?: Layer.Layer<Secrets, never, Store>) => {
  const pagesDir = join(dataDir, PAGES_DIR) // knowledge pages as Markdown files (page-files.ts)
  const store = Layer.provideMerge(PageSync(pagesDir), Store.layer(dbPath, pagesDir))
  const withSecrets = Layer.provideMerge(secrets ?? Secrets.layer, store)
  const base = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(Engines.layer, Tools.layer), withSecrets), DataDir.layer(dataDir), DbPath.layer(dbPath))
  const withAccounts = Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.layer, Audit.layer, Connections.layer, BrowserService.layer), base)
  return Layer.mergeAll(Layer.provideMerge(Runtime.layer, withAccounts), Actor.local)
}

// A phone's request through the relay, run through this server's own app: the local guard admits it with the session
// secret, which only this process holds (the phone never gets it). Plain fetch: the app's answer goes back as it came.
export const serveLocally = (port: number) => (req: Request) =>
  Effect.tryPromise(async (signal) => {
    const url = new URL(req.url)
    const headers = new Headers(req.headers)
    headers.set(SESSION_HEADER, SESSION)
    const init: RequestInit = { method: req.method, headers, signal }
    if (req.method !== "GET" && req.method !== "HEAD") init.body = await req.arrayBuffer()
    return fetch(`http://127.0.0.1:${port}${url.pathname}${url.search}`, init)
  })

// Entry point also used by the desktop app.
export async function start() {
  const dataDir = process.env.ZOREL_HOME ?? defaultDataDir()
  mkdirSync(dataDir, { recursive: true }) // don't spawn a shell just to create the folder
  // Server mode (spec 014): by environment only; misconfigured, it refuses to start rather than run open.
  let mode: ServerMode | undefined
  try {
    mode = serverModeFrom(process.env)
  } catch (e) {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
  const port = mode?.port ?? Number(process.env.PORT ?? 4317)
  if (mode) process.env.ZOREL_ORIGIN = mode.publicUrl.origin // OAuth services send people back to the public URL
  if (mode?.mcpUrl) process.env.ZOREL_MCP_ORIGIN = mode.mcpUrl.origin // what a program is told to call (programs/tokens.ts)
  process.env.ZOREL_ORIGIN ??= `http://127.0.0.1:${port}` // where OAuth services send the person back (oauth.ts)
  if (!mode) await Effect.runPromise(resetPending(dataDir))
  const dbPathNow = () => process.env.ZOREL_DB ?? dbPathIn(dataDir)
  await Effect.runPromise(importPending(dataDir, dbPathNow()))
  const dbPath = dbPathNow() // asked again: an import cut in the middle may have had the old zero.db out of the way
  // A server keeps its secrets in the file vault (no keychain to rely on), the auth secret among them, made once.
  const server = mode && (await Effect.runPromise(serverSetup(mode, dataDir, dbPath)))
  // A phone reaches this desktop sealed (specs/021-mobile-app/relay.md): on this computer's network, on PHONE_PORT, and
  // through the relay when its address is set. Desktop mode only, and not with ZOREL_PHONE=off: the desktop's tests run
  // engines on this computer, and they must not take PHONE_PORT or print a pairing code. The invite is printed here: open the link on the phone.
  const phones =
    mode || process.env.ZOREL_PHONE === "off"
      ? Phones.off
      : Phones.layer({ dbPath, dataDir, serveLocal: serveLocally(port), localBase: `ws://127.0.0.1:${port}`, localHeaders: () => ({ [SESSION_HEADER]: SESSION }), port: PHONE_PORT, relayUrl: RELAY_URL })
  AppLive(server?.routes, phones).pipe(
    HttpRouter.serve,
    Layer.provide(services(dbPath, dataDir, mode ? Secrets.file(dataDir) : undefined)),
    Layer.provide(server ? Layer.mergeAll(Layer.succeed(People, server.people), Layer.succeed(WebPush, server.push)) : Layer.empty),
    Layer.provide(BunHttpServer.layer({ port, hostname: mode?.host ?? "127.0.0.1" })),
    Layer.provide(LoggerLive),
    Layer.launch,
    BunRuntime.runMain
  )
  watchParent()
  if (!mode) void sweepReset(dataDir) // what a reset set aside goes while Zorel is already open
  addCliDirsToPath() // agent CLIs installed in their usual folders are found even when this process's PATH lacks them
  // The desktop app starts this server and names itself in ZOREL_PARENT_PID (watchParent). The server has no UI (D11).
  if (mode) console.info(server?.needsOwner ? `Zorel needs its first owner: run \`zorel-server pair\` on this machine for their code.` : `Zorel is up at ${mode.publicUrl.origin}`)
  else if (!process.env.ZOREL_PARENT_PID) console.info(`Zorel's server is up at http://127.0.0.1:${port}`)
  return `http://127.0.0.1:${port}`
}

// A reset the person asked for (reset.ts), before anything opens the database. One cut halfway goes on here; one that
// can't go on stops the start: a database made now would be erased by the next one.
const resetPending = (dataDir: string) =>
  applyPendingReset(dataDir, { forget: forgetInKeychain }).pipe(
    Effect.tap((done) => Effect.sync(() => { if (done) console.info("Zorel was reset") })),
    Effect.catchTag("ResetHalfway", (e) => Effect.sync(() => { console.error(e.message); process.exit(1) }))
  )

// An import left pending (transfer.ts), before anything opens the database. One that can't be applied leaves the data as
// it was and Zorel opens with it; one stuck halfway stops the start, or an empty database would be made in its place.
const importPending = (dataDir: string, dbPath: string) =>
  applyPendingImport(dataDir, dbPath).pipe(
    Effect.tap((applied) => Effect.sync(() => { if (applied) console.info("imported workspace applied") })),
    Effect.catchTag("ImportHalfway", (e) => Effect.sync(() => { console.error(e.message); process.exit(1) })),
    Effect.catch((e) => Effect.sync(() => console.error("import not applied:", e))),
    Effect.provide(BunServices.layer)
  )

// Server mode's identity (auth.ts): its secret from the vault (made once), its tables, the routes and guard.
const serverSetup = Effect.fn("server.setup")(function* (mode: ServerMode, dataDir: string, dbPath: string) {
  const vault = fileVault(dataDir)
  let secret = vault.get(AUTH_SECRET)
  if (!secret) {
    secret = randomBytes(32).toString("base64url")
    yield* vault.set(AUTH_SECRET, secret)
  }
  const a = makeAuth({ dbPath, secret, mode })
  yield* migrateAuth(a)
  // The server's identity key (devices check it at pairing), made once into the vault.
  const identity = yield* serverIdentity(vault.get(SERVER_KEY), (jwk) => vault.set(SERVER_KEY, jwk))
  // Someone removed (FR-008, FR-019): their routines pause and they leave every project; their sessions and devices
  // are already gone (team-routes.ts).
  const onRemoved = (personId: string) => Effect.gen(function* () {
    a.db.query("UPDATE routines SET enabled = 0 WHERE chat_id IN (SELECT id FROM chats WHERE owner_id = ?)").run(personId)
    a.db.query("DELETE FROM project_members WHERE person_id = ?").run(personId)
    a.db.query("DELETE FROM programs WHERE person_id = ?").run(personId)
    a.db.query("UPDATE devices SET state = 'revoked' WHERE person_id = ?").run(personId)
    const bot = yield* MeetingBot
    const agenda = yield* Agenda
    const store = yield* Store
    const runtime = yield* Runtime
    const whatsapp = yield* WhatsApp
    const { hub } = yield* Tools
    // What they had started stops now: a turn waiting for their OK (or running with their connections) ends, and the
    // approval it waited on closes with it. Their connections to the team's connectors close too (the keys go in revokeOf).
    const live = yield* store.liveTurnsOf(personId)
    yield* Effect.forEach(live, (t) => runtime.interrupt(t.chatId, t.id), { discard: true })
    yield* Effect.forEach(yield* store.unscopedMcpServers(), (s) => hub.close(s.id, personId), { discard: true })
    yield* Effect.all([
      revokeOf(personId),
      Effect.forEach(bot.live().filter((call) => call.personId === personId), (call) => bot.stop(call.meetingId), { discard: true }),
      agenda.disconnectGoogle(personId).pipe(Effect.orDie),
      Effect.flatMap(store.whatsappNumbers(personId), (mine) => Effect.forEach(mine, (n) => whatsapp.remove(n.id), { discard: true }))
    ], { concurrency: "unbounded", discard: true })
  })
  return { routes: serverRoutes(mode, a, identity, onRemoved), people: directoryOf(a), push: webPush(identity), needsOwner: !hasOwner(a) }
})

// Started by the desktop app: exit when it's gone (it crashed or was killed without stopping the server).
function watchParent() {
  const parent = Number(process.env.ZOREL_PARENT_PID)
  if (!parent) return
  setInterval(() => {
    try {
      process.kill(parent, 0)
    } catch {
      process.exit(0)
    }
  }, 5000).unref()
}

if (import.meta.main) await start()
