// Provider accounts (ARCHITECTURE §6.1): several logins per provider, each in its own CLI folder.
// Zorel runs the official login/status/logout commands with that folder and only keeps what the CLI
// reports for display (e-mail, plan). It never stores the token; for an extra Antigravity account it reads
// only the e-mail field of the login file agy wrote (agy has no status command).
import type { AccountProvider, AccountUsage, AccountWindow, ModelInfo, ProviderAccount } from "@zorel/contracts"
import { BunServices } from "@effect/platform-bun"
import { Cache, Context, Deferred, Effect, Exit, Layer, Result, Semaphore } from "effect"
import { ChildProcess, type ChildProcessSpawner } from "effect/process"
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import { join, resolve, sep } from "node:path"
import { DataDir } from "#server/storage/data-dir"
import { type AccountRow, Store } from "#server/db"
import { ANTIGRAVITY_FILE_LOGIN, antigravityDir, antigravityGeminiDir, antigravityLoginFile, type CliModel, parseAntigravityModels, readAntigravityLimits, readAntigravityModels, splitModel } from "#server/engines"
import { readClaudeLimits, readClaudeModels } from "#server/engines/claude-sdk"
import { readCodexLimits, readCodexModels } from "#server/engines/codex"
import { which } from "#server/cli/index"
import { runToEnd } from "#server/lib/command"
import { scopedFork, sharedRun } from "#server/lib/scoped-run"

// Limit readings (ARCHITECTURE §10.2): cached 4 min; a failure waits 5, 10, 20, 40 min, then 1 h.
const LIMITS_TTL_MS = 4 * 60_000
const LIMITS_BACKOFF_MS = 5 * 60_000
const LIMITS_BACKOFF_MAX_MS = 60 * 60_000

// The stored reading; older rows kept a single { usedPercent, resetsAt } and read as nothing.
const usageOf = (a: AccountRow): AccountUsage | null => (a.usage && Array.isArray((a.usage as AccountUsage).windows) ? (a.usage as AccountUsage) : null)
const SERVER = process.env.ZOREL_SERVER === "1"
const SCREEN_MAX = 4000
// A terminal's text without its colors and cursor moves, for the web to show as is.
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching terminal escapes is the point
const unstyled = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\r/g, "")
const plain = (s: string) => unstyled(s).trim()

/** The first link a sign-in printed: without the colors and hyperlink codes a CLI wraps it in, and whole (a space or a line's end follows it) unless `ended`. */
export const signInLink = (screen: string, ended = false): string | null => (ended ? /https?:\/\/\S+/ : /https?:\/\/\S+(?=\s)/).exec(unstyled(screen))?.[0] ?? null

// Which account provider serves a model provider.
const ACCOUNT_OF_MODEL: Record<string, AccountProvider> = { "claude-cli": "claude", "codex-cli": "codex", antigravity: "antigravity" }
/** A subscription's models can answer only while one of its accounts is signed in: the program being here isn't enough. */
export const answerable = (models: ReadonlyArray<ModelInfo>, accounts: ReadonlyArray<Pick<ProviderAccount, "provider" | "loggedIn">>): ModelInfo[] =>
  models.map((m) => {
    const mine = accounts.filter((a) => a.provider === ACCOUNT_OF_MODEL[m.provider])
    return m.available && mine.length > 0 && !mine.some((a) => a.loggedIn) ? { ...m, available: false } : m
  })
const defaultId = (p: AccountProvider) => `${p}-default`

interface Status {
  readonly loggedIn: boolean
  readonly identity: string | null
}
const SIGNED_OUT: Status = { loggedIn: false, identity: null }
const NOT_INSTALLED = 127 // the shell's own code for a command that isn't there

const processEnv = () => {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v
  return env
}

type Unread = { readonly message: string } // why a CLI gave no reading

// What each provider's CLI needs: the account's environment, and its status, login and logout commands.
interface Cli {
  readonly bin: string
  readonly env: (a: Pick<AccountRow, "home">) => Record<string, string>
  readonly status: (a: AccountRow) => Effect.Effect<Status | undefined, never, ChildProcessSpawner.ChildProcessSpawner> // undefined: it gave no answer, which isn't a sign-out
  readonly login: (a: Pick<AccountRow, "home">) => string[]
  readonly logout: string[] | null // null: deleting the account's folder signs it out
  readonly pastesCode?: true // the sign-in always waits for a code pasted back (on a desktop too)
  readonly limits?: (a: AccountRow) => Effect.Effect<ReadonlyArray<AccountWindow>, Unread, ChildProcessSpawner.ChildProcessSpawner> // absent: the CLI reports no limits
}

// One of its CLI's commands, run to the end (30 s at most): what it printed, and -1 when it gave no answer.
const run = Effect.fnUntraced(function* (a: AccountRow, args: ReadonlyArray<string>) {
  const cli = CLIS[a.provider as AccountProvider]
  const bin = which(cli.bin)
  if (!bin) return { code: NOT_INSTALLED, out: "" }
  if (a.home) mkdirSync(a.home, { recursive: true })
  return yield* runToEnd(ChildProcess.make(bin, args, { stdin: "ignore", env: cli.env(a), forceKillAfter: "1 second" })).pipe(
    Effect.timeout("30 seconds"),
    Effect.map(({ code, out, err }) => ({ code, out: `${out}\n${err}` })),
    Effect.catch((e) => Effect.as(Effect.logWarning(`accounts: ${cli.bin} ${args.join(" ")} gave no answer`, e.message), { code: -1, out: "" }))
  )
})

// An extra Antigravity account is signed in when its .gemini holds agy's login file; who it is, that file's e-mail.
export function antigravityFileStatus(geminiDir: string): Status {
  const file = antigravityLoginFile(geminiDir)
  if (!existsSync(file)) return SIGNED_OUT
  try {
    const email = (JSON.parse(readFileSync(file, "utf8")) as { id_token_email?: unknown }).id_token_email
    return { loggedIn: true, identity: typeof email === "string" && email ? email : null }
  } catch (e) {
    console.warn(`[accounts] unreadable Antigravity login file in ${geminiDir}:`, e instanceof Error ? e.message : e)
    return SIGNED_OUT
  }
}

const CLIS: Record<AccountProvider, Cli> = {
  claude: {
    bin: "claude",
    env: (a) => ({ ...processEnv(), ...(a.home && { CLAUDE_CONFIG_DIR: a.home }) }),
    status: (a) =>
      Effect.map(run(a, ["auth", "status", "--json"]), ({ code, out }) => {
        try {
          const s = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1))
          return { loggedIn: !!s.loggedIn, identity: [s.email, s.subscriptionType].filter(Boolean).join(" · ") || null }
        } catch {
          return code === NOT_INSTALLED ? SIGNED_OUT : undefined
        }
      }),
    login: () => ["auth", "login", "--claudeai"],
    logout: ["auth", "logout"],
    limits: (a) => readClaudeLimits(a.home ?? undefined)
  },
  codex: {
    bin: "codex",
    env: (a) => ({ ...processEnv(), ...(a.home && { CODEX_HOME: a.home }) }),
    status: (a) =>
      Effect.map(run(a, ["login", "status"]), ({ code, out }) => {
        const loggedIn = code === 0 && /logged in/i.test(out) && !/not logged in/i.test(out)
        if (!loggedIn) return code === NOT_INSTALLED || /not logged in/i.test(out) ? SIGNED_OUT : undefined
        return { loggedIn, identity: /using (\w+)/i.exec(out)?.[1] ?? null }
      }),
    login: () => ["login", ...(SERVER ? ["--device-auth"] : [])],
    logout: ["logout"],
    limits: (a) => readCodexLimits(a.home!)
  },
  // agy signs in with a link and a code pasted back. The default account is its keychain login (who it is isn't
  // printed); an extra one keeps its login in its folder (ANTIGRAVITY_FILE_LOGIN).
  antigravity: {
    bin: "agy",
    env: (a) => ({ ...processEnv(), ...(a.home && ANTIGRAVITY_FILE_LOGIN) }),
    status: (a) => (a.home ? Effect.sync(() => antigravityFileStatus(antigravityGeminiDir(a.home!))) : Effect.map(run(a, ["models"]), ({ code, out }) => (code === -1 ? undefined : { loggedIn: parseAntigravityModels(out).length > 0, identity: null }))),
    login: (a) => ["acp", "--disable-telemetry", "--gemini-dir", antigravityDir(a.home ? antigravityGeminiDir(a.home) : undefined), "--login"],
    logout: null,
    pastesCode: true,
    limits: (a) => readAntigravityLimits(a.home)
  }
}

// Codex's default account always has a folder of Zorel's; Claude's and Antigravity's are the CLI's own login.
const defaultHome = (p: AccountProvider, root: string) => (p === "codex" ? join(root, defaultId(p)) : null)

/** A default account's sign-in for a terminal (`zorel-server signin`): the arguments and the environment its CLI takes. */
export function terminalSignIn(p: AccountProvider, dataDir: string): { bin: string; args: string[]; env: Record<string, string> } {
  const a = { home: defaultHome(p, resolve(dataDir, "accounts")) }
  if (a.home) mkdirSync(a.home, { recursive: true })
  return { bin: CLIS[p].bin, args: CLIS[p].login(a), env: { ...CLIS[p].env(a), BROWSER: "none" } }
}

interface AccountsService {
  readonly list: Effect.Effect<ProviderAccount[]>
  readonly create: (provider: AccountProvider, label: string) => Effect.Effect<ProviderAccount>
  readonly rename: (id: string, label: string) => Effect.Effect<ProviderAccount | undefined>
  readonly remove: (id: string) => Effect.Effect<"ok" | "not-found" | "default">
  readonly login: (id: string) => Effect.Effect<{ url: string | null; output?: string } | "not-found" | "busy" | "cli_unavailable">
  // On a server (spec 014): what the person pasted back from the provider's page, typed into the waiting CLI.
  readonly answer: (id: string, code: string) => Effect.Effect<boolean>
  // The account a turn runs on: the chosen one if it serves this model, otherwise the provider's default.
  readonly resolve: (model: string, accountId: string | null) => Effect.Effect<AccountRow | undefined>
  // Asks its CLI now whether nobody is signed in. False when it says someone is, and when it gives no answer.
  readonly signedOut: (id: string) => Effect.Effect<boolean>
  // When someone last signed in through Zorel since it started; a failure older than that says nothing about the account.
  readonly signedInAt: (id: string) => number | undefined
  // Failover (§6.1): a subscription that hit its limit waits until `until`; the last limit reading is kept.
  readonly hold: (id: string, until: number) => Effect.Effect<void>
  // A reading from a running session: its windows replace the ones with the same id.
  readonly observe: (id: string, windows: ReadonlyArray<AccountWindow>) => Effect.Effect<void>
  // Reads all windows now from the CLI (§10.2): one reading at a time, cached 4 min (`fresh`: read anyway), failures back off.
  readonly refreshLimits: (id: string, fresh?: boolean) => Effect.Effect<ProviderAccount | undefined>
  // The models the default logins offer, with their real names ("opus" → "Opus 5.5"). Kept in preferences,
  // served at once and re-read in the background after an hour; a failed read keeps the last list.
  readonly cliModels: Effect.Effect<CliModels>
  readonly forgetCliModels: Effect.Effect<void> // a CLI was just installed: read its models again
}

type CliModels = Partial<Record<"claude-cli" | "codex-cli" | "antigravity", ReadonlyArray<CliModel>>>
const CLI_MODELS_KEY = "cliModels"
const CLI_MODELS_TTL_MS = 60 * 60_000
const CLI_MODELS_RETRY_MS = 5 * 60_000

// A sign-in under way: the link its CLI printed and, when it waits for a code pasted back, its terminal and what that shows.
interface SigningIn {
  link: string | null
  screen: string
  readonly pasted: boolean
  terminal?: Bun.Terminal | undefined
}

export class Accounts extends Context.Service<Accounts, AccountsService>()("Accounts") {
  static layer = Layer.effect(
    Accounts,
    Effect.gen(function* () {
      const store = yield* Store
      const dataDir = yield* DataDir
      const root = resolve(dataDir, "accounts")
      // Default accounts: Claude and Antigravity use the CLI's own login; Codex always gets a Zorel-owned folder (the
      // app-server would load the user's config.toml otherwise; see engines/codex.ts).
      yield* store.ensureAccount({ id: defaultId("claude"), label: "Claude", kind: "subscription", provider: "claude", home: null, secret: null, baseUrl: null, identity: null })
      yield* store.ensureAccount({ id: defaultId("antigravity"), label: "Antigravity", kind: "subscription", provider: "antigravity", home: null, secret: null, baseUrl: null, identity: null })
      yield* store.ensureAccount({ id: defaultId("codex"), label: "Codex", kind: "subscription", provider: "codex", home: defaultHome("codex", root), secret: null, baseUrl: null, identity: null })

      const platform = yield* Effect.context<ChildProcessSpawner.ChildProcessSpawner>()
      const fork = yield* scopedFork
      const readingLock = yield* Semaphore.make(1) // one limit reading at a time, across accounts
      const failures = new Map<string, { count: number; next: number }>()
      // When every window was last read. Not the saved `readAt`: a turn's notice moves it too, and brings a single window.
      const readAll = new Map<string, number>()
      const signingIn = new Map<string, SigningIn>()
      const signIns = new Map<string, number>() // account → when its last sign-in here ended well
      // Who each account is signed in as, asked of its CLI at most every 30 s (5 s when it gave no answer).
      const statuses = yield* Cache.makeWith(
        (id: string) => Effect.flatMap(store.account(id), (a): Effect.Effect<Status | undefined, never, ChildProcessSpawner.ChildProcessSpawner> => (a ? CLIS[a.provider as AccountProvider].status(a) : Effect.succeed(SIGNED_OUT))),
        { capacity: 1000, timeToLive: (exit) => (Exit.isSuccess(exit) && exit.value ? "30 seconds" : "5 seconds") }
      )
      const status = (id: string) => Effect.provide(Cache.get(statuses, id), platform)
      const toPublic = (a: AccountRow) =>
        Effect.map(status(a.id), (s): ProviderAccount => ({
          id: a.id, label: a.label, kind: a.kind, provider: a.provider, isDefault: a.id === defaultId(a.provider as AccountProvider),
          installed: !!which(CLIS[a.provider as AccountProvider].bin),
          loggedIn: s ? s.loggedIn : !!a.identity, // no answer: as signed in as it has ever been
          identity: s?.identity ?? a.identity, loggingIn: signingIn.has(a.id),
          limitedUntil: a.limitedUntil && a.limitedUntil > Date.now() ? a.limitedUntil : null, usage: usageOf(a), createdAt: a.createdAt
        }))
      // Only folders Zorel created can be deleted.
      const owned = (home: string | null) => !!home && resolve(home).startsWith(root + sep)

      // Runs the CLI's sign-in to its end, then reads who it is. `link`: the first one it prints, or null when it ends without.
      const signInWith = (a: AccountRow, args: string[], now: SigningIn, link: Deferred.Deferred<string | null>) => {
        const decoder = new TextDecoder()
        const seen = (data: Uint8Array) => {
          const text = decoder.decode(data, { stream: true })
          now.screen = (now.screen + text).slice(-SCREEN_MAX)
          const url = signInLink(now.screen)
          if (!url) return
          now.link ??= url
          Deferred.doneUnsafe(link, Effect.succeed(url))
        }
        const env = CLIS[a.provider as AccountProvider].env(a)
        // Bun's own spawn: Effect's has no terminal to give.
        const start = () =>
          now.pasted
            ? Bun.spawn(args, { env: { ...env, TERM: "dumb", BROWSER: "none" }, terminal: { cols: 200, rows: 50, data: (_t, data) => seen(new Uint8Array(data)) } })
            : Bun.spawn(args, { env, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
        const scan = (s: ReadableStream<Uint8Array>) =>
          Effect.forkScoped(Effect.promise(async () => {
            for await (const chunk of s) seen(chunk)
          }))
        return Effect.gen(function* () {
          const proc = yield* Effect.acquireRelease(Effect.sync(start), (p) => Effect.sync(() => {
            p.kill()
            p.terminal?.close()
          }))
          now.terminal = proc.terminal
          if (proc.stdout instanceof ReadableStream) yield* scan(proc.stdout)
          if (proc.stderr instanceof ReadableStream) yield* scan(proc.stderr)
          yield* Effect.promise(() => proc.exited)
        }).pipe(
          Effect.scoped,
          Effect.catchCause((cause) => Effect.logWarning(`accounts: the ${a.provider} sign-in didn't run`, cause)),
          Effect.ensuring(Effect.suspend(() => {
            signingIn.delete(a.id)
            return Effect.andThen(Cache.invalidate(statuses, a.id), Deferred.succeed(link, null))
          })),
          Effect.andThen(status(a.id)),
          Effect.tap((s) => Effect.sync(() => s?.loggedIn && signIns.set(a.id, Date.now()))),
          Effect.flatMap((s) => (s?.identity ? Effect.asVoid(store.updateAccount(a.id, { identity: s.identity })) : Effect.void))
        )
      }

      // The models each default login offers, read from its CLI; one that fails keeps the list it had, and is tried again in 5 min.
      const readModels = Effect.fnUntraced(function* (previous: CliModels) {
        const of = (id: keyof CliModels, read: Effect.Effect<ReadonlyArray<CliModel>, Unread, ChildProcessSpawner.ChildProcessSpawner>) =>
          read.pipe(
            Effect.tapError((e) => Effect.logWarning(`accounts: couldn't read the models of ${id}`, e.message)),
            Effect.result,
            Effect.map((got) => ({ id, got }))
          )
        const all = yield* Effect.all([of("claude-cli", readClaudeModels(undefined)), of("codex-cli", readCodexModels(join(root, defaultId("codex")))), of("antigravity", readAntigravityModels)], { concurrency: "unbounded" })
        const models: CliModels = { ...previous }
        for (const { id, got } of all) if (Result.isSuccess(got) && got.success.length) models[id] = got.success
        const at = Date.now() - (all.some(({ got }) => Result.isFailure(got)) ? CLI_MODELS_TTL_MS - CLI_MODELS_RETRY_MS : 0)
        yield* store.setPreference(CLI_MODELS_KEY, JSON.stringify({ models, at }))
        return models
      })
      // Asked again while a read is under way, it's the same read; nothing is kept after (the preference keeps it).
      let known: CliModels = {}
      const reading = yield* sharedRun((_: "models") => Effect.provide(readModels(known), platform))

      const service: AccountsService = {
        list: Effect.flatMap(store.accounts(), (rows) => Effect.forEach(rows, toPublic, { concurrency: "unbounded" })),
        create: (provider, label) =>
          Effect.gen(function* () {
            const id = crypto.randomUUID()
            mkdirSync(join(root, id), { recursive: true })
            yield* store.ensureAccount({ id, label, kind: "subscription", provider, home: join(root, id), secret: null, baseUrl: null, identity: null })
            return yield* toPublic((yield* store.account(id))!)
          }),
        rename: (id, label) => Effect.flatMap(store.updateAccount(id, { label }), (a) => (a ? toPublic(a) : Effect.succeed(undefined))),
        remove: (id) =>
          Effect.gen(function* () {
            const a = yield* store.account(id)
            if (!a) return "not-found" as const
            if (a.id === defaultId(a.provider as AccountProvider)) return "default" as const
            // Log out first so the CLI drops its stored credentials (e.g. the macOS keychain entry).
            const logout = CLIS[a.provider as AccountProvider].logout
            if (logout) yield* Effect.provide(run(a, logout), platform)
            if (owned(a.home) && existsSync(a.home!)) rmSync(a.home!, { recursive: true, force: true })
            yield* store.removeAccount(id)
            yield* Cache.invalidate(statuses, id)
            return "ok" as const
          }),
        login: (id) =>
          Effect.gen(function* () {
            const a = yield* store.account(id)
            if (!a) return "not-found" as const
            // A sign-in already waiting for its pasted code shows again (the screen that asked for it was left).
            const under = signingIn.get(id)
            if (under) return under.pasted ? { url: under.link, output: plain(under.screen) } : ("busy" as const)
            const cli = CLIS[a.provider as AccountProvider]
            const bin = which(cli.bin)
            if (!bin) return "cli_unavailable" as const
            if (a.home) mkdirSync(a.home, { recursive: true })
            // On a server there's no browser to open: the CLI runs in a terminal of its own, shows the link (and a
            // device code), and reads the code the person pastes back (answer). On a desktop it opens the browser
            // itself, unless its sign-in always takes a pasted code (agy): then it runs in a terminal there too.
            const pasted = SERVER || !!cli.pastesCode
            const now: SigningIn = { link: null, screen: "", pasted }
            signingIn.set(id, now)
            const link = yield* Deferred.make<string | null>()
            fork(signInWith(a, [bin, ...cli.login(a)], now, link)) // it goes on after this answer, until the CLI ends or Zorel does
            const url = yield* Deferred.await(link).pipe(Effect.timeoutOrElse({ duration: "8 seconds", orElse: () => Effect.sync(() => (now.link ??= signInLink(now.screen, true))) }))
            if (!pasted) return { url }
            yield* Effect.sleep("600 millis") // the device code comes just after the link
            return { url, output: plain(now.screen) }
          }),
        answer: (id, code) =>
          Effect.sync(() => {
            const t = signingIn.get(id)?.terminal
            if (!t) return false
            t.write(`${code.trim()}\r`)
            return true
          }),
        resolve: (model, accountId) =>
          Effect.gen(function* () {
            const provider = ACCOUNT_OF_MODEL[splitModel(model).provider]
            if (!provider) return undefined
            const chosen = accountId ? yield* store.account(accountId) : undefined
            return chosen?.provider === provider ? chosen : yield* store.account(defaultId(provider))
          }),
        signedOut: (id) => Effect.andThen(Cache.invalidate(statuses, id), Effect.map(status(id), (s) => s?.loggedIn === false)),
        signedInAt: (id) => signIns.get(id),
        hold: (id, until) => Effect.asVoid(store.updateAccount(id, { limitedUntil: until })),
        observe: (id, windows) =>
          Effect.gen(function* () {
            const a = yield* store.account(id)
            if (!a) return
            const kept = (usageOf(a)?.windows ?? []).filter((w) => !windows.some((n) => n.id === w.id))
            yield* store.updateAccount(id, { usage: { windows: [...kept, ...windows], readAt: Date.now() } })
          }),
        refreshLimits: (id, force = false) =>
          Effect.gen(function* () {
            const a = yield* store.account(id)
            if (!a) return undefined
            const backoff = failures.get(id)
            const fresh = !force && Date.now() - (readAll.get(id) ?? 0) < LIMITS_TTL_MS
            const limits = CLIS[a.provider as AccountProvider].limits
            if (limits && !fresh && (!backoff || Date.now() >= backoff.next)) {
              const windows = yield* Semaphore.withPermit(readingLock)(limits(a).pipe(Effect.provide(platform), Effect.tapError((e) => Effect.logWarning(`accounts: couldn't read the limits of ${a.provider}`, e.message)), Effect.option))
              if (windows._tag === "Some") {
                failures.delete(id)
                readAll.set(id, Date.now())
                yield* store.updateAccount(id, { usage: { windows: windows.value, readAt: Date.now() } })
              } else {
                const n = (backoff?.count ?? 0) + 1
                failures.set(id, { count: n, next: Date.now() + Math.min(LIMITS_BACKOFF_MAX_MS, LIMITS_BACKOFF_MS * 2 ** (n - 1)) })
              }
            }
            return yield* toPublic((yield* store.account(id))!)
          }),
        cliModels: Effect.gen(function* () {
          const raw = yield* store.preference(CLI_MODELS_KEY)
          let saved: { at: number; models: CliModels } | undefined
          try {
            saved = raw ? JSON.parse(raw) : undefined
          } catch {
            saved = undefined // re-read below
          }
          if (saved && Date.now() - saved.at < CLI_MODELS_TTL_MS) return saved.models
          known = saved?.models ?? {}
          const read = reading("models")
          if (!saved) return yield* read
          fork(read)
          return known
        }),
        forgetCliModels: store.setPreference(CLI_MODELS_KEY, "")
      }
      return service
    })
  ).pipe(Layer.provide(BunServices.layer))
}
