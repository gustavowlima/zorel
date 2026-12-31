// The agents' browser (see docs: the chat's Browser panel). One headless Chromium for the whole server, opened on
// first use by Playwright over a pipe only the server holds (never a debugging port another process here could
// reach): the installed Google Chrome, else Microsoft Edge, else the Chromium bundled with the desktop app (or
// Playwright's own). Each agent browses in a context of its own (cookies, storage, logins apart from the others; the
// person's tabs in one more), saved encrypted under the data folder so a site signed into once stays signed in.
// Each chat has its own tabs; the agents drive them through the tools below (read the page as an accessibility
// snapshot with [ref=eN] handles, act on a ref), and the Browser panel watches the chat's active tab live (CDP
// screencast) and can take over: while a person holds the browser, every agent tool on that chat is refused.
import { randomBytes } from "node:crypto"
import { dirname, join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { type BrowserAct, type BrowserTab, PanelFrame, type PanelViewport } from "@zorel/contracts/browser"
import { Context, Data, Deferred, Effect, Fiber, FileSystem, Layer, Option, Queue, Schedule, Schema, Scope, Semaphore } from "effect"
import { ChildProcess } from "effect/process"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import type * as Playwright from "playwright-core"
import type { Browser, BrowserContext, CDPSession, Dialog, Page } from "playwright-core"

// playwright-core isn't compiled into the server binary: at run time it reads its own files (package.json,
// browsers.json) through __dirname, which `bun build --compile` freezes at the build machine's path, so the
// installed app crashed on the first browser use. The desktop app ships the package next to the server and
// names it in ZOREL_PLAYWRIGHT; in development it's the ordinary dependency.
const playwright = (): typeof Playwright => require(process.env.ZOREL_PLAYWRIGHT || "playwright-core")
import { DataDir } from "#server/storage/data-dir"
import { Actor } from "#server/access/access"
import { runToEnd } from "#server/lib/command"
import { scopedFork, scopedRun } from "#server/lib/scoped-run"
import { openScheme } from "./browser-guard"
import { egressProxy, type LocalPort } from "./egress-proxy"
import { Actions, Audit } from "#server/access/audit"
import { Store } from "#server/db"
import { closeWhenEnded } from "#server/server-mode/live-sessions"
import { BROWSER_KEY, Secrets, seal as sealText, unseal as unsealText } from "#server/secrets"

// Where to find a browser, in order: Google Chrome, Microsoft Edge (on every Windows), then Playwright's headless
// Chromium (PLAYWRIGHT_BROWSERS_PATH: the server image has it; the desktop app downloads it once, when neither of the
// others is installed: installChromium).
const CHANNELS = ["chrome", "msedge", undefined] as const
const IDLE_MS = 15 * 60_000 // a browser nobody used or watched this long closes (logins are saved); reopens on use
export const ACTION_MS = 15_000
export const NAV_MS = 30_000
const START_MS = 30_000 // an installed browser that takes longer won't start: the next one is tried (Playwright's own wait is 3 minutes)
export const VIEWPORT = { width: 1280, height: 800 }
// The page as a phone draws it, while the person who holds control chose that (their view, not the agent's: takeViewport).
const PHONE_VIEWPORT = { width: 390, height: 844 }
export const AIM_MS = 300 // a watched agent's cursor reaches the element before it acts, so the person sees where
const ACT_FRESH_MS = 20_000 // a panel opened this soon after an action still shows it
const YOU = "you" // the profile of the tabs a person opens from the panel

type TabInfo = BrowserTab

interface ChatBrowser {
  readonly tabs: Map<string, Page>
  readonly profiles: Map<string, string> // tab → whose context it lives in
  active: string | undefined
  pressed?: Page | undefined // where a person's drag holds the button down
  userControl: boolean // a person holds the browser: agent tools are refused
  // who, for how long (a lease): `until` is when it ends unless the holder touches the page again; `notified` is the
  // last time the panels heard the new end (renewals are told at most every few seconds)
  // phone: the holder drew the page at the phone's size; it goes back to the computer's when the lease ends
  holder?: { person: string; log: (taken: boolean) => void; until: number; notified: number; phone: boolean } | undefined
  sensitive: boolean // a password or card field has focus: only the holder gets the pictures
  readonly viewing: Semaphore.Semaphore // one change of the chat's live view at a time
  readonly loading: Map<string, number> // per tab: frames still loading (a page's loads can overlap)
  readonly watchers: Set<Watcher>
  notices: number // counts what the panels were told, so one overtaken by a newer change is dropped (notify)
  lastFrame?: Uint8Array | undefined // a still page sends no new frames: a panel that attaches gets this one
  dialogs: string[] // alerts/confirms/prompts the page opened since the last tool result (told to the agent)
  nextDialog?: { accept: boolean; text?: string | undefined } | undefined // how to answer the next one (default: dismiss)
  actor: string | null // the agent whose tool runs now (null: the chat's assistant)
  lastAct?: BrowserAct | undefined // for a panel that attaches mid-work
}

export type { BrowserAct }

// A Browser panel attached to a chat: it gets state changes and the active tab's frames.
export interface Watcher {
  readonly person?: string // who watches (spec 014): a field with a secret in focus is hidden from all but the holder
  readonly state: (s: { tabs: ReadonlyArray<TabInfo>; userControl: boolean; holder?: string | undefined; masked: boolean; leaseEndsAt: number | null; viewport: PanelViewport }) => void
  readonly frame: (jpeg: Uint8Array) => Effect.Effect<void> // ends once sent (or dropped for a newer one)
  readonly act: (a: BrowserAct) => void
}

/** Why the browser can't do what was asked, in Zorel's own words. */
export class BrowserError extends Data.TaggedError("BrowserError")<{ readonly message: string }> {}
/** What Playwright couldn't do. Its words may quote the page, or what was being typed into it. */
export class PageFailed extends Data.TaggedError("PageFailed")<{ readonly message: string }> {}
/** Something done on a page. */
export const use = <A>(act: () => Promise<A>): Effect.Effect<A, PageFailed> =>
  Effect.tryPromise({ try: act, catch: (e) => new PageFailed({ message: (e instanceof Error ? e.message : String(e)).split("\n")[0]! }) })
/** The same, when its not working out changes nothing: undefined then. */
export const quiet = <A>(act: () => Promise<A>): Effect.Effect<A | undefined> => Effect.orElseSucceed(use(act), () => undefined)
// A line to Chrome itself about one page, closed with the scope.
const cdpOf = (page: Page) => Effect.acquireRelease(use(() => page.context().newCDPSession(page)), (cdp) => quiet(() => cdp.detach()))
// A tab takes a viewport size; one that won't is logged (its panels then draw the size it really has).
const resizePage = (page: Page, size: { width: number; height: number }) =>
  use(() => page.setViewportSize(size)).pipe(Effect.catch((e) => Effect.logWarning("browser: a tab would not take its size", e.message)))
const LEASE_MS = 2 * 60 * 1000 // control returns to the agents after this long without input from the holder
const LEASE_NOTIFY_MS = 5_000 // how often the panels hear a renewed lease's new end
const ACK_WAIT_MS = 500 // Chrome's next frame waits for the watchers to take this one, but never longer than this
// Whether a field holds a secret: a password, or a card's number, date or code. Self-contained (it runs in the page). A
// password field stays one after the page's "show password" turns it into plain text (FOCUS_SCRIPT remembers it).
export const isSecretField = (e: unknown): boolean =>
  e instanceof HTMLInputElement &&
  (e.type === "password" || /-password|cc-|card|cvc|cvv|csc/i.test([e.autocomplete, e.name, e.id].join(" ")) || !!(window as unknown as { __zorelSecrets?: WeakSet<Element> }).__zorelSecrets?.has(e))
// In every page: whether the focused field holds a secret, told to Zorel.
const FOCUS_SCRIPT = `(() => {
  const isSecret = (window.__zorelSecret = ${isSecretField.toString()})
  const seen = (window.__zorelSecrets = new WeakSet())
  const secret = (e) => { const yes = isSecret(e); if (yes) seen.add(e); return yes }
  addEventListener("focusin", (e) => window.__zorelFocus?.(secret(e.composedPath()[0])), true)
  addEventListener("focusout", () => window.__zorelFocus?.(false), true)
  // A password shown as plain text can't be copied into another field or site.
  const keep = (e) => { if (secret(e.composedPath()[0])) { e.preventDefault(); e.stopImmediatePropagation() } }
  for (const type of ["copy", "cut", "dragstart"]) addEventListener(type, keep, true)
})()`

// A context's name from an agent id (YOU for the person, "assistant" without an agent): also its file name. On a team
// server (spec 014) it's the agent's browser for one person, "<agent>--<person>": a site an agent signed in to for
// someone stays theirs. Locally (person "local" or none) it's the agent's own, as before.
const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]/g, "")
export const profileOf = (agentId: string | undefined, person?: string) => {
  const agent = clean(agentId ?? "assistant").slice(0, 36) || "assistant"
  return person && person !== "local" ? `${agent}--${clean(person).slice(0, 26)}` : agent
}

/** The preference with the language of the app of whoever a profile works for; a project's shared browser has none. */
export const languageKey = (profile: string) => `language:${/--.+$/.exec(profile)?.[0] ?? ""}`

type State = Awaited<ReturnType<BrowserContext["storageState"]>>

// Saved logins: AES-256-GCM with a key from the system keychain, so the file alone (readable by anything that can
// read the data folder, agents included) gives nothing away.
export const seal = (key: Buffer, state: State) => sealText(key, JSON.stringify(state))
export const unseal = (key: Buffer, bytes: Buffer): State => JSON.parse(unsealText(key, bytes)) as State

// Playwright's Chromium (headless, or the whole one the Meet sign-in shows) into PLAYWRIGHT_BROWSERS_PATH, with its own installer. A compiled server runs it as
// Bun itself (BUN_BE_BUN), so this works in the desktop app without a separate Bun.
export const installChromium = (which: "chromium-headless-shell" | "chromium" = "chromium-headless-shell") => Effect.gen(function* () {
  const pkg = require.resolve(join(process.env.ZOREL_PLAYWRIGHT || "playwright-core", "package.json"))
  yield* Effect.logInfo("browser: neither Chrome nor Edge found, downloading Chromium (once)")
  const { code, err } = yield* runToEnd(
    ChildProcess.make(process.execPath, [join(dirname(pkg), "cli.js"), "install", which], { stdin: "ignore", env: { BUN_BE_BUN: "1" }, extendEnv: true })
  ).pipe(Effect.timeout("10 minutes"))
  if (code !== 0) return yield* new BrowserError({ message: err.trim().split("\n")[0]! })
}).pipe(Effect.mapError((e) => new BrowserError({ message: `Couldn't download a browser: ${e.message}` })))

// The first browser that starts, in CHANNELS order; with none, Playwright's Chromium is downloaded and started.
// Behind a proxy nothing goes around it: loopback too (Playwright's default), and no UDP from WebRTC.
const launch = (proxy?: string) => {
  const start = (channel: (typeof CHANNELS)[number]) =>
    use(() => playwright().chromium.launch({ headless: true, timeout: START_MS, ...(channel && { channel }), ...(proxy && { proxy: { server: proxy }, args: ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp"] }) }))
  const first = Effect.firstSuccessOf(CHANNELS.map(start))
  return Effect.catch(first, () =>
    Effect.andThen(installChromium(), Effect.mapError(first, (e) => new BrowserError({ message: `No browser to run: install Google Chrome. (${e.message})` })))
  )
}

const newChat = (): ChatBrowser => ({ tabs: new Map(), profiles: new Map(), active: undefined, userControl: false, sensitive: false, viewing: Semaphore.makeUnsafe(1), loading: new Map(), watchers: new Set(), notices: 0, dialogs: [], actor: null })

type Who = { readonly person: string }
const NO_HISTORY = { back: false, forward: false }

/**
 * The server's browser, for as long as the scope lasts: what its pages' events start ends with it, and then the logins
 * are saved and it closes. `egress`: a team server's, the only way out, which doesn't reach the host's own network
 * (egress-proxy.ts) but for the previews of the chats a browser has tabs in: so each profile has its own.
 */
export const makeBrowsers = Effect.fnUntraced(function* (stateDir: string, key: Buffer, egress?: (local?: LocalPort) => Effect.Effect<string, never, Scope.Scope>, languageOf: (profile: string) => Effect.Effect<string | undefined> = () => Effect.succeed(undefined)) {
  const fs = yield* FileSystem.FileSystem
  const start = Effect.provide(launch(egress && (yield* egress())), yield* Effect.context<Effect.Services<ReturnType<typeof launch>>>())
  // Playwright's events are callbacks: what they start are fibers of this scope.
  const fork = yield* scopedFork
  // A downloaded Chromium lives with the data (the desktop app ships none); set before playwright first loads.
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= join(stateDir, "..", "engine")

  let browser: Browser | undefined
  let lastUse = Date.now()
  const contexts = new Map<string, BrowserContext>()
  const chats = new Map<string, ChatBrowser>()
  const ways = new Map<string, string>() // each profile's way out, kept while the server runs
  const scope = yield* Effect.scope
  let previewIn: (chatIds: ReadonlyArray<string>, port: number) => Effect.Effect<boolean> = () => Effect.succeed(false)
  const wayOut = Effect.fnUntraced(function* (profile: string) {
    if (!egress) return undefined
    const mine = () => [...chats].flatMap(([id, c]) => ([...c.profiles.values()].includes(profile) ? [id] : []))
    const server = ways.get(profile) ?? (yield* Effect.provideService(egress((port) => Effect.suspend(() => previewIn(mine(), port))), Scope.Scope, scope))
    ways.set(profile, server)
    return { server }
  })
  const casts = new Map<string, { page: Page; cdp: CDPSession }>() // each watched chat's live view
  const opening = yield* Semaphore.make(1) // the browser and its contexts open, and close when idle, one at a time

  const chat = (chatId: string): ChatBrowser => {
    const c = chats.get(chatId) ?? newChat()
    chats.set(chatId, c)
    return c
  }
  const file = (profile: string) => join(stateDir, `${profile}.bin`)

  // ---------- profiles and their logins ----------

  /** Writes a profile's logins (after the agent acted, after a person, at exit). */
  const save = Effect.fnUntraced(function* (profile: string) {
    const ctx = contexts.get(profile)
    const state = ctx && (yield* quiet(() => ctx.storageState({ indexedDB: true })))
    if (!state) return
    // A whole file or none: a crash mid-write must not lose the profile's sign-ins.
    const tmp = `${file(profile)}.${randomBytes(4).toString("hex")}.tmp`
    yield* fs.makeDirectory(stateDir, { recursive: true }).pipe(
      Effect.andThen(fs.writeFile(tmp, seal(key, state), { mode: 0o600 })),
      Effect.andThen(fs.rename(tmp, file(profile))),
      Effect.uninterruptible,
      Effect.catch((e) => Effect.logWarning(`browser: logins of ${profile} not saved`, e.message))
    )
  })
  /** Saves them without anyone waiting for it. */
  const keep = (profile: string) => Effect.sync(() => void fork(save(profile)))

  // A profile's saved logins (a file that no longer decrypts starts empty).
  const savedLogins = Effect.fnUntraced(function* (profile: string) {
    if (!(yield* Effect.orElseSucceed(fs.exists(file(profile)), () => false))) return undefined
    return yield* fs.readFile(file(profile)).pipe(
      Effect.flatMap((bytes) => Effect.try({ try: () => unseal(key, Buffer.from(bytes)), catch: (e) => new PageFailed({ message: String(e) }) })),
      Effect.catch((e) => Effect.as(Effect.logWarning(`browser: saved logins of ${profile} not readable, starting empty`, e.message), undefined))
    )
  })

  // A profile's context, opening the browser on first use. Once started it is finished: a turn that ends meanwhile would
  // leave a browser nobody knows of.
  const context = (profile: string) =>
    Effect.gen(function* () {
      lastUse = Date.now()
      const open = contexts.get(profile)
      if (open) return open
      const running = browser ?? (yield* start)
      browser = running
      const storageState = yield* savedLogins(profile)
      const proxy = yield* wayOut(profile)
      const locale = yield* languageOf(profile)
      const made = yield* use(() => running.newContext({ viewport: VIEWPORT, acceptDownloads: false, ...(locale && { locale }), ...(proxy && { proxy }), ...(storageState && { storageState }) }))
      yield* use(() => made.exposeBinding("__zorelFocus", ({ page }, on: unknown) => focus(page, on === true)))
      yield* use(() => made.addInitScript(FOCUS_SCRIPT))
      // Where a request goes is the proxy's to decide; what never goes through it (file:) isn't asked for.
      if (proxy) yield* use(() => made.route("**/*", (route) => (openScheme(route.request().url()) ? route.continue() : route.abort("blockedbyclient"))))
      contexts.set(profile, made)
      return made
    }).pipe(Effect.uninterruptible, Semaphore.withPermit(opening))

  // Every profile's logins saved, the browser closed (its memory back).
  const shut = Effect.gen(function* () {
    yield* Effect.forEach(contexts.keys(), save, { discard: true })
    const running = browser
    browser = undefined
    contexts.clear()
    casts.clear()
    for (const c of chats.values()) {
      c.tabs.clear()
      c.profiles.clear()
      c.active = undefined
      c.lastFrame = undefined
    }
    if (running) yield* quiet(() => running.close())
  })
  yield* Effect.addFinalizer(() => shut)
  // Unused and unwatched for IDLE_MS, it closes; the next use reopens it.
  const idle = () => !!browser && Date.now() - lastUse >= IDLE_MS && ![...chats.values()].some((c) => c.watchers.size || c.userControl)
  yield* Effect.suspend(() => (idle() ? shut : Effect.void)).pipe(Semaphore.withPermit(opening), Effect.repeat(Schedule.spaced("1 minute")), Effect.forkScoped)

  /** Signs a profile out of one site: the cookies sent to it and what it stored. Its open pages there load again, signed out. */
  const forgetSite = Effect.fn("browser.forgetSite")(function* (profile: string, origin: string) {
    if (!contexts.has(profile) && !(yield* Effect.orElseSucceed(fs.exists(file(profile)), () => false))) return // never used: nothing to forget
    const ctx = yield* context(profile)
    for (const { name, domain, path } of yield* use(() => ctx.cookies(origin))) yield* use(() => ctx.clearCookies({ name, domain, path }))
    const open = ctx.pages().filter((p) => URL.parse(p.url())?.origin === origin)
    const page = open[0] ?? (yield* Effect.acquireRelease(use(() => ctx.newPage()), (made) => quiet(() => made.close())))
    const cdp = yield* cdpOf(page)
    yield* use(() => cdp.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" }))
    yield* Effect.forEach(open, (p) => quiet(() => p.reload({ timeout: NAV_MS, waitUntil: "domcontentloaded" })), { concurrency: "unbounded", discard: true })
    yield* save(profile)
  }, Effect.scoped)

  // ---------- tabs ----------

  // Whether a tab's history has a page before and after the current one (Chrome's own history, read over CDP).
  const history = (page: Page) =>
    cdpOf(page).pipe(
      Effect.flatMap((cdp) => use(() => cdp.send("Page.getNavigationHistory"))),
      Effect.map((h) => ({ back: h.currentIndex > 0, forward: h.currentIndex < h.entries.length - 1 })),
      Effect.scoped,
      Effect.orElseSucceed(() => NO_HISTORY)
    )

  const tabs = (chatId: string): Effect.Effect<TabInfo[]> => {
    const c = chat(chatId)
    return Effect.forEach(
      [...c.tabs],
      ([id, page]) =>
        Effect.map(Effect.all([history(page), quiet(() => page.title())], { concurrency: 2 }), ([{ back, forward }, title]) => ({
          id, url: page.url(), title: title ?? "", active: id === c.active, owner: c.profiles.get(id) ?? YOU, canGoBack: back, canGoForward: forward, loading: (c.loading.get(id) ?? 0) > 0
        })),
      { concurrency: "unbounded" }
    )
  }

  // Tells the chat's panels what changed (tabs, titles, control).
  const notify = Effect.fnUntraced(function* (chatId: string) {
    const c = chat(chatId)
    if (!c.watchers.size) return
    // Reading the tabs takes a moment. One that a newer change overtook is dropped: sent late, it would bring back a tab
    // that has closed since.
    const turn = ++c.notices
    const now = yield* tabs(chatId)
    if (turn !== c.notices) return
    const viewport: PanelViewport = c.holder?.phone ? "phone" : "desktop"
    const state = { tabs: now, userControl: c.userControl, holder: c.holder?.person, masked: c.sensitive, leaseEndsAt: c.holder?.until ?? null, viewport }
    for (const w of c.watchers) w.state(state)
  })
  const changed = (chatId: string) => void fork(notify(chatId))

  // A page joins the chat as its active tab (a new one, or a popup a page opened: same profile).
  const adopt = (chatId: string, page: Page, profile: string): Effect.Effect<string> =>
    Effect.gen(function* () {
      const id = crypto.randomUUID()
      const c = chat(chatId)
      c.tabs.set(id, page)
      c.profiles.set(id, profile)
      if (c.holder?.phone) fork(resizePage(page, PHONE_VIEWPORT)) // a tab opened while the person sees a phone
      c.active = id
      page.on("framenavigated", (f) => f === page.mainFrame() && changed(chatId))
      page.on("load", () => changed(chatId))
      page.on("popup", (popup) => void fork(adopt(chatId, popup, profile)))
      page.on("dialog", (d) => void fork(answerDialog(chatId, d)))
      page.on("close", () => {
        c.tabs.delete(id)
        c.profiles.delete(id)
        c.loading.delete(id)
        if (c.active === id) {
          c.active = [...c.tabs.keys()].at(-1)
          // What was on screen went with it: its last picture, and a password field that had focus.
          c.lastFrame = undefined
          c.sensitive = false
        }
        fork(watch(chatId))
        changed(chatId)
      })
      // Frames still loading, from Chrome's own events: a tab shows as loading while the count is above zero. The panels
      // hear only when it changes between idle and loading. Chrome ends this line with the page.
      const cdp = yield* quiet(() => page.context().newCDPSession(page))
      if (cdp) {
        yield* quiet(() => cdp.send("Page.enable"))
        const bump = (d: number) => {
          const before = (c.loading.get(id) ?? 0) > 0
          const now = Math.max(0, (c.loading.get(id) ?? 0) + d)
          c.loading.set(id, now)
          if (before !== now > 0) changed(chatId)
        }
        cdp.on("Page.frameStartedLoading", () => bump(1))
        cdp.on("Page.frameStoppedLoading", () => bump(-1))
      }
      yield* watch(chatId)
      changed(chatId)
      return id
    })

  const newTab = Effect.fn("browser.newTab")(function* (chatId: string, url?: string, profile = profileOf(undefined)) {
    const to = url && (yield* webUrl(url)) // before any tab opens
    const ctx = yield* context(profile)
    const { id, page } = yield* Effect.uninterruptible(Effect.flatMap(use(() => ctx.newPage()), (page) => Effect.map(adopt(chatId, page, profile), (id) => ({ id, page }))))
    if (to) yield* quiet(() => page.goto(to, { timeout: NAV_MS, waitUntil: "domcontentloaded" }))
    return id
  })

  // A page's alert/confirm/prompt never blocks the agent: it is answered (dismissed unless the agent asked to
  // accept the next one with browser_dialog) and reported in the next tool result.
  const answerDialog = Effect.fnUntraced(function* (chatId: string, d: Dialog) {
    const c = chat(chatId)
    // While a person holds the browser the dialog is theirs: the agent's next-dialog rule waits, and nothing is reported.
    if (c.userControl) return void (yield* quiet(() => d.dismiss()))
    const how = c.nextDialog
    c.nextDialog = undefined
    yield* quiet(() => (how?.accept ? d.accept(how.text) : d.dismiss()))
    c.dialogs.push(`${d.type()} "${d.message().slice(0, 300)}" → ${how?.accept ? "accepted" : "dismissed"}`)
  })

  const select = Effect.fnUntraced(function* (chatId: string, tabId: string) {
    const c = chat(chatId)
    if (!c.tabs.has(tabId)) return yield* new BrowserError({ message: `No tab ${tabId} in this chat.` })
    c.active = tabId
    yield* watch(chatId)
    yield* notify(chatId)
  })

  const noTab = (tabId: string) => new BrowserError({ message: `No tab ${tabId} in this chat. Call browser_tabs to list them.` })

  /** The active tab, opening one in this profile when the chat has none. */
  const page = Effect.fnUntraced(function* (chatId: string, tabId?: string, profile?: string) {
    lastUse = Date.now()
    const c = chat(chatId)
    if (tabId) return c.tabs.get(tabId) ?? (yield* noTab(tabId))
    // An agent works in tabs of its own context only: never the person's (signed in as them) or another agent's.
    const own = (id: string | undefined) => !!id && c.tabs.has(id) && (!profile || c.profiles.get(id) === profile)
    if (!own(c.active)) yield* select(chatId, [...c.tabs.keys()].find(own) ?? (yield* newTab(chatId, undefined, profile)))
    return c.tabs.get(c.active!) ?? (yield* new BrowserError({ message: "The tab closed. Open the page again." }))
  })

  // ---------- what the panels see ----------

  // A secret field took or lost focus in one of the chats' pages (FOCUS_SCRIPT). Only the active tab is shown.
  const focus = (page: Page, on: boolean) => {
    for (const [chatId, c] of chats) {
      if (c.active && c.tabs.get(c.active) === page && c.sensitive !== on) {
        c.sensitive = on
        changed(chatId)
      }
    }
  }

  // One frame to the panels that may see it. The next comes once they took this one: a slow connection slows Chrome, not
  // a queue; a panel that takes too long isn't waited for, and goes on taking it.
  const showFrame = Effect.fnUntraced(function* (c: ChatBrowser, cdp: CDPSession, f: { data: string; sessionId: number }) {
    const jpeg = Buffer.from(f.data, "base64")
    // A secret field in focus: only the holder sees the page move; the others keep the picture from before.
    const to = [...c.watchers].filter((w) => !c.sensitive || (c.holder && w.person === c.holder.person))
    if (!c.sensitive) c.lastFrame = jpeg
    yield* Effect.timeoutOption(Fiber.awaitAll(to.map((w) => fork(w.frame(jpeg)))), ACK_WAIT_MS)
    yield* quiet(() => cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }))
  })

  // Screencasts the active tab of each chat a panel watches. One change at a time per chat, so two at once (a tab opening
  // while a panel attaches) never leave a second CDP session behind.
  const watch = (chatId: string): Effect.Effect<void> => {
    const c = chat(chatId)
    return Effect.gen(function* () {
      const page = c.watchers.size && c.active ? c.tabs.get(c.active) : undefined
      const current = casts.get(chatId)
      if (current?.page === page) return
      if (current) {
        casts.delete(chatId)
        yield* quiet(() => current.cdp.send("Page.stopScreencast"))
        yield* quiet(() => current.cdp.detach())
      }
      const cdp = page && (yield* quiet(() => page.context().newCDPSession(page)))
      if (!cdp) return
      casts.set(chatId, { page, cdp })
      cdp.on("Page.screencastFrame", (f) => void fork(showFrame(c, cdp, f)))
      yield* quiet(() => cdp.send("Page.startScreencast", { format: "jpeg", quality: 70, maxWidth: VIEWPORT.width, maxHeight: VIEWPORT.height, everyNthFrame: 1 }))
    }).pipe(Effect.uninterruptible, Semaphore.withPermit(c.viewing))
  }

  /** A panel watches the chat for as long as the scope lasts. */
  const attach = (chatId: string, w: Watcher) =>
    Effect.gen(function* () {
      lastUse = Date.now()
      const c = chat(chatId)
      yield* Effect.acquireRelease(
        Effect.sync(() => c.watchers.add(w)),
        () =>
          Effect.suspend(() => {
            c.watchers.delete(w)
            fork(watch(chatId))
            // The holder's last panel gone (closed, the window left, the connection dropped): the browser goes back to the agents.
            const holderLeft = !!c.holder && ![...c.watchers].some((x) => x.person === c.holder?.person)
            return c.userControl && (holderLeft || !c.watchers.size) ? handBack(chatId) : Effect.void
          })
      )
      yield* watch(chatId)
      yield* notify(chatId)
      if (c.lastFrame) fork(w.frame(c.lastFrame))
      if (c.lastAct && Date.now() - c.lastAct.at < ACT_FRESH_MS) w.act(c.lastAct)
    })

  /**
   * A small picture of each browser in the chat (its shown tab, else its latest one), for the panel's cards: taken by
   * Chrome at a third of the size, so a card's preview is a few KB, not a full frame.
   */
  const previews = (chatId: string, scale = 0.3): Effect.Effect<Record<string, string>> => {
    const c = chat(chatId)
    const pick = new Map<string, Page>()
    for (const [id, page] of c.tabs) {
      const owner = c.profiles.get(id) ?? YOU
      if (c.profiles.get(c.active ?? "") !== owner || id === c.active) pick.set(owner, page)
    }
    const shoot = (page: Page) => {
      const size = page.viewportSize() ?? VIEWPORT // the page's size now: a phone's while its holder sees one
      return cdpOf(page).pipe(
        Effect.flatMap((cdp) => use(() => cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 55, clip: { x: 0, y: 0, width: size.width, height: size.height, scale } }))),
        Effect.scoped,
        Effect.option
      )
    }
    return Effect.map(
      Effect.forEach([...pick], ([owner, page]) => Effect.map(shoot(page), (shot) => (Option.isSome(shot) ? [[owner, shot.value.data] as const] : [])), { concurrency: "unbounded" }),
      (shots) => Object.fromEntries(shots.flat())
    )
  }

  // ---------- control ----------

  // Every tab of the chat takes the size.
  const resize = (chatId: string, size: { width: number; height: number }) => Effect.forEach([...chat(chatId).tabs.values()], (page) => resizePage(page, size), { concurrency: "unbounded", discard: true })

  /**
   * A person takes control, or keeps it: each input renews the lease. One holder at a time: someone else's input while
   * the lease lasts is refused. `log` records taking and returning (the activity log).
   */
  const takeControl = (chatId: string, by: { readonly person: string; readonly log?: ((taken: boolean) => void) | undefined }): Effect.Effect<void, BrowserError> =>
    Effect.suspend(() => {
      const c = chat(chatId)
      const now = Date.now()
      if (c.holder && c.holder.person !== by.person) return Effect.fail(new BrowserError({ message: "Someone else has control of this browser." }))
      if (c.holder) {
        c.holder.until = now + LEASE_MS
        // The panels hear the new end at most every LEASE_NOTIFY_MS, not on every key.
        if (now - c.holder.notified < LEASE_NOTIFY_MS) return Effect.void
        c.holder.notified = now
      } else {
        const holder = { person: by.person, log: by.log ?? (() => {}), until: now + LEASE_MS, notified: now, phone: false }
        c.holder = holder
        c.userControl = true
        holder.log(true)
        fork(leaseOf(chatId, c, holder))
      }
      changed(chatId)
      return Effect.void
    })

  // Waits for a lease to run out, however many times it is renewed, then hands the browser back.
  const leaseOf = (chatId: string, c: ChatBrowser, holder: NonNullable<ChatBrowser["holder"]>) =>
    Effect.gen(function* () {
      while (c.holder === holder && holder.until > Date.now()) yield* Effect.sleep(holder.until - Date.now())
      if (c.holder === holder) yield* handBack(chatId)
    })

  /** The browser goes back to the agents: handed back, or the lease ran out. */
  const handBack = (chatId: string): Effect.Effect<void> =>
    Effect.sync(() => {
      const c = chat(chatId)
      if (c.userControl) fork(save(activeProfile(chatId) ?? YOU)) // what they signed into stays
      c.holder?.log(false)
      // The page goes back to the size the agent works at.
      if (c.holder?.phone) fork(resize(chatId, VIEWPORT))
      const pressed = c.pressed // a drag cut half way (the panel closed): the agent must not go on with it
      if (pressed) fork(quiet(() => pressed.mouse.up()))
      c.pressed = undefined
      c.holder = undefined
      c.userControl = false
      changed(chatId)
    })

  /**
   * The person's view of the page: the phone's size while they hold control and chose it. The tabs take the size before
   * the state says so, so the panels never draw a size the tabs don't have. A lease that ends meanwhile undoes it.
   */
  const takeViewport = Effect.fnUntraced(function* (chatId: string, by: Who) {
    const c = chat(chatId)
    if (c.holder?.person !== by.person) return yield* new BrowserError({ message: "Take control first." })
    if (c.holder.phone) return
    yield* resize(chatId, PHONE_VIEWPORT)
    if (c.holder?.person !== by.person) return yield* resize(chatId, VIEWPORT)
    c.holder.phone = true
    changed(chatId)
  })

  /**
   * The person hands their view back to the computer's size. Control ending does the same (handBack), so the agent's
   * clicks, which are mapped with VIEWPORT, always land where they aim.
   */
  const releaseViewport = Effect.fnUntraced(function* (chatId: string, by: Who) {
    const c = chat(chatId)
    if (c.holder?.person !== by.person || !c.holder.phone) return
    yield* resize(chatId, VIEWPORT)
    if (c.holder?.person === by.person) c.holder.phone = false
    changed(chatId)
  })

  /** Whose context the chat's active tab lives in. */
  const activeProfile = (chatId: string): string | undefined => {
    const c = chat(chatId)
    return c.active ? c.profiles.get(c.active) : undefined
  }

  return {
    chat, // one chat's own state
    tabs, newTab, select, page, previews, attach, keep, forgetSite, takeControl, handBack, takeViewport, releaseViewport, activeProfile,
    closeTab: (chatId: string, tabId: string) => Effect.suspend(() => {
      const tab = chat(chatId).tabs.get(tabId)
      return tab ? use(() => tab.close()) : Effect.void
    }),
    /**
     * Whether a browser (a profile) is one of this chat's: a person may open tabs in it (to sign in for that agent). The
     * person's own browser (theirs alone on a team server), or one of the chat's agents'.
     */
    owns: (chatId: string, profile: string, mine = YOU) => profile === mine || (!profile.startsWith(YOU) && [...chat(chatId).profiles.values()].includes(profile)),
    /** A tab an agent names (browser_tabs select/close) must be one of its own. */
    ownTab: (chatId: string, tabId: string, profile: string) =>
      Effect.suspend(() => {
        const c = chat(chatId)
        if (!c.tabs.has(tabId)) return Effect.fail(noTab(tabId))
        return c.profiles.get(tabId) === profile ? Effect.void : Effect.fail(new BrowserError({ message: "That tab isn't yours: it belongs to the user or another agent." }))
      }),
    /** On a team server: which of this machine's ports are previews of these chats (runtime/previews.ts says). */
    previewsBy: (asks: typeof previewIn) => { previewIn = asks },
    /** It reaches no local site but those. */
    fenced: egress !== undefined,
    held: (chatId: string) => chat(chatId).userControl,
    watched: (chatId: string) => chat(chatId).watchers.size > 0,
    /** A secret field has focus and this person doesn't hold the browser: no picture of it for them. */
    hiddenFrom: (chatId: string, person: string) => chat(chatId).sensitive && chat(chatId).holder?.person !== person,
    /** Agent tools pass here first: a person holding the browser blocks them. */
    guard: (chatId: string) =>
      Effect.suspend(() => (chat(chatId).userControl ? Effect.fail(new BrowserError({ message: "A person has control of the browser right now. Wait for them to hand it back, then read the page again." })) : Effect.void)),
    /** Where an agent's cursor is on its page now; undefined while a person holds the browser. */
    lastAct: (chatId: string) => (chat(chatId).userControl ? undefined : chat(chatId).lastAct),
    setNextDialog: (chatId: string, accept: boolean, text?: string) => {
      chat(chatId).nextDialog = { accept, text }
    },
    takeDialogs: (chatId: string): string[] => chat(chatId).dialogs.splice(0),
    /** Whose tool runs now in this chat (runBrowserTool), and what it does: sent to the chat's panels as it happens. */
    setActor: (chatId: string, agentId: string | null) => {
      chat(chatId).actor = agentId
    },
    act: (chatId: string, a: Omit<BrowserAct, "agentId" | "at">) => {
      const c = chat(chatId)
      const next: BrowserAct = { ...a, agentId: c.actor, at: Date.now() }
      // The cursor stays where the agent last pointed until it points elsewhere.
      c.lastAct = next.x === undefined && c.lastAct?.agentId === next.agentId ? { ...next, x: c.lastAct.x, y: c.lastAct.y } : next
      for (const w of c.watchers) w.act(c.lastAct)
    }
  } as const
})
export type Browsers = Effect.Success<ReturnType<typeof makeBrowsers>>

const normalizeUrl = (url: string) => (/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`)
// Agents browse the web only: file:, chrome:, view-source: and the like would read this computer without asking.
const WEB = /^https?:\/\//i
export const webUrl = (url: string): Effect.Effect<string, BrowserError> => {
  const u = normalizeUrl(url)
  return WEB.test(u) ? Effect.succeed(u) : Effect.fail(new BrowserError({ message: "Only http and https addresses." }))
}

export class BrowserService extends Context.Service<BrowserService, Browsers>()("BrowserService") {
  static layer = Layer.effect(
    BrowserService,
    Effect.gen(function* () {
      const dataDir = yield* DataDir
      const secrets = yield* Secrets
      // The key the saved logins are sealed with: made once, kept in the keychain.
      if (!secrets.get(BROWSER_KEY)) yield* secrets.set(BROWSER_KEY, randomBytes(32).toString("hex"))
      const key = Buffer.from(secrets.get(BROWSER_KEY)!, "hex")
      const egress = process.env.ZOREL_SERVER === "1" ? (local?: LocalPort) => egressProxy(undefined, undefined, undefined, local) : undefined
      const store = yield* Store
      return yield* makeBrowsers(join(dataDir, "browser", "state"), key, egress, (profile) => Effect.orElseSucceed(store.preference(languageKey(profile)), () => undefined))
    })
  ).pipe(Layer.provide(BunServices.layer))
}

// ---------- the Browser panel's socket ----------

// A browser named by the panel: a profile's shape (profileOf), else none (the person's own).
const ownerOf = (o: unknown) => (typeof o === "string" && /^[a-z0-9-]{1,64}$/.test(o) ? o : undefined)
const clampWheel = (n: number) => Math.max(-5000, Math.min(5000, n))
const decodeFrame = Schema.decodeUnknownOption(Schema.fromJsonString(PanelFrame))
// One frame from the panel (the contract's shape), normalized: a click is left or right, once or twice; a wheel step is
// bounded; an owner that isn't a profile means the person's own browser. Undefined when it isn't one of ours.
export function parsePanelFrame(raw: string): PanelFrame | undefined {
  const f = Option.getOrUndefined(decodeFrame(raw))
  switch (f?.t) {
    case "click":
      return { t: "click", x: f.x, y: f.y, button: f.button === "right" ? "right" : "left", clicks: f.clicks === 2 ? 2 : 1 }
    case "wheel":
      return { ...f, dx: clampWheel(f.dx), dy: clampWheel(f.dy) }
    case "open":
    case "newtab":
      return { ...f, owner: ownerOf(f.owner) }
    default:
      return f
  }
}

// What a panel frame does. Any input means a person is driving: the browser is theirs until "release". Looking is not
// driving: "view" shows a tab and "previews" asks for the cards' pictures, both leave the agents at work.
// A tab a person opens goes in the browser they're looking at (an agent's: to sign in for it), else their own.
// On a team server watching and controlling are separate (spec 014 FR-020): `who` says whether this person may drive.
type Driver = { person: string; mayControl: boolean; log?: (taken: boolean) => void }
const LOCAL_DRIVER: Driver = { person: "local", mayControl: true }
const applyPanelFrame = Effect.fnUntraced(function* (b: Browsers, chatId: string, f: PanelFrame, reply: (msg: object) => Effect.Effect<void>, mine = YOU, who: Driver = LOCAL_DRIVER) {
  if (f.t === "view") return yield* b.select(chatId, f.id)
  if (f.t === "previews") return yield* reply({ t: "previews", previews: b.hiddenFrom(chatId, who.person) ? {} : yield* b.previews(chatId) })
  if (!who.mayControl) return yield* reply({ t: "error", message: "watch_only" })
  if (f.t === "release") return yield* b.handBack(chatId)
  if (f.t === "take") return yield* b.takeControl(chatId, who) // Assumir: control without touching the page
  if (f.t === "viewport") return yield* f.size === "phone" ? b.takeViewport(chatId, who) : b.releaseViewport(chatId, who)
  const into = (owner: string | undefined) => (owner && b.owns(chatId, owner, mine) ? owner : mine)
  if (f.t === "open") {
    const url = normalizeUrl(f.url.trim())
    if (WEB.test(url)) yield* b.select(chatId, yield* b.newTab(chatId, url, into(f.owner)))
    return
  }
  yield* b.takeControl(chatId, who)
  if (f.t === "newtab") return void (yield* b.newTab(chatId, undefined, into(f.owner)))
  if (f.t === "tab") return yield* b.select(chatId, f.id)
  if (f.t === "close") return yield* b.closeTab(chatId, f.id)
  // A person drives the tab they're looking at, in whichever browser it is (an agent's: to sign in for it); with no
  // tab yet, one of their own.
  const page = yield* b.page(chatId, undefined, b.activeProfile(chatId) ?? mine)
  if (f.t === "drag") b.chat(chatId).pressed = f.do === "up" ? undefined : page
  return yield* driveBrowserPage(page, f)
})

export const driveBrowserPage = Effect.fnUntraced(function* (page: Page, f: PanelFrame) {
  const at = (x: number, y: number) => [x * VIEWPORT.width, y * VIEWPORT.height] as const
  switch (f.t) {
    case "click":
      return yield* use(() => page.mouse.click(...at(f.x, f.y), { button: f.button ?? "left", clickCount: f.clicks ?? 1 }))
    case "drag":
      yield* use(() => page.mouse.move(...at(f.x, f.y)))
      if (f.do === "down") yield* use(() => page.mouse.down())
      else if (f.do === "up") yield* use(() => page.mouse.up())
      return
    case "wheel":
      yield* use(() => page.mouse.move(...at(f.x, f.y)))
      return yield* use(() => page.mouse.wheel(f.dx, f.dy))
    case "key":
      return yield* use(() => page.keyboard.press(f.key))
    case "text":
      return yield* use(() => page.keyboard.insertText(f.text))
    case "nav": {
      const url = normalizeUrl(f.url.trim())
      if (WEB.test(url)) yield* use(() => page.goto(url, { timeout: NAV_MS, waitUntil: "domcontentloaded" }))
      return
    }
    case "back":
      return void (yield* quiet(() => page.goBack({ timeout: NAV_MS })))
    case "forward":
      return void (yield* quiet(() => page.goForward({ timeout: NAV_MS })))
    case "reload":
      return void (yield* quiet(() => page.reload({ timeout: NAV_MS })))
  }
})

// GET /api/browser/picture?chat=…&owner=… : one browser now, for the browser card in a reply: its picture (JPEG in
// base64), its address and what an agent does there (BrowserAct), read together so the cursor stands on the page it points
// at; 204 when that browser has no tab. Behind the same session check as the rest of /api.
export const BrowserPicture = HttpRouter.add(
  "GET",
  "/api/browser/picture",
  Effect.gen(function* () {
    const req = yield* HttpServerRequest.HttpServerRequest
    const q = new URL(req.url, "http://x").searchParams
    const chatId = q.get("chat") ?? ""
    // The person's own browser, or an agent's for them (spec 014: "<agent>--<person>" on a team server).
    const me = (yield* Actor).id
    const asked = ownerOf(q.get("owner")) ?? YOU
    const store = yield* Store
    const chat = yield* store.chat(chatId)
    if (!chat) return HttpServerResponse.jsonUnsafe({ error: "chat_not_found" }, { status: 404 })
    // An agent's browser for this person, or the project's when it shares one (as the runtime picks it).
    const shared = chat.projectId ? (yield* store.project(chat.projectId))?.sharedBrowser : false
    const owner = asked === YOU ? profileOf(YOU, me) : asked.includes("--") ? asked : profileOf(asked, shared ? `p-${chat.projectId}` : me)
    const b = yield* BrowserService
    if (b.hiddenFrom(chatId, me)) return HttpServerResponse.empty({ status: 204 })
    const shot = (yield* b.previews(chatId, CARD_SCALE))[owner]
    if (!shot) return HttpServerResponse.empty({ status: 204 })
    const mine = (yield* b.tabs(chatId)).filter((tab) => tab.owner === owner)
    const url = (mine.find((tab) => tab.active) ?? mine.at(-1))?.url
    return HttpServerResponse.jsonUnsafe({ picture: shot, url, act: b.lastAct(chatId) }, { headers: { "cache-control": "no-store" } })
  })
)
const CARD_SCALE = 0.6 // a reply's browser card is about half the page's width

// GET /api/browser?chat=… upgrades to a WebSocket: down, the chat's state as text ({"t":"state",tabs,userControl})
// and the active tab's frames as JPEG bytes; up, PanelFrame JSON. Local only (LocalOnly checks Host and Origin).
export const BrowserSocket = HttpRouter.add(
  "GET",
  "/api/browser",
  Effect.gen(function* () {
    const req = yield* HttpServerRequest.HttpServerRequest
    const chatId = new URL(req.url, "http://x").searchParams.get("chat") ?? ""
    const store = yield* Store
    if (!(yield* store.chat(chatId))) return HttpServerResponse.jsonUnsafe({ error: "chat_not_found" }, { status: 404 })
    const b = yield* BrowserService
    const socket = yield* req.upgrade
    const { write } = yield* socket.writer
    const reader = yield* socket.reader
    const run = yield* scopedRun
    const send = (msg: object) => Effect.ignore(write(JSON.stringify(msg)))
    // A slow panel gets the newest frame, never a queue: while one is being written, only the latest waits.
    const ready = yield* Queue.sliding<void>(1)
    let waiting: { readonly jpeg: Uint8Array; readonly taken: Deferred.Deferred<void> } | undefined
    const sendFrame = Effect.fnUntraced(function* (jpeg: Uint8Array) {
      const old = waiting
      const taken = Deferred.makeUnsafe<void>()
      waiting = { jpeg, taken }
      if (old) yield* Deferred.succeed(old.taken, undefined) // the one waiting is old now
      yield* Queue.offer(ready, undefined)
      yield* Deferred.await(taken)
    })
    yield* Queue.take(ready).pipe(
      Effect.flatMap(() => {
        const next = waiting
        waiting = undefined
        return next ? Effect.ensuring(Effect.ignore(write(next.jpeg)), Deferred.succeed(next.taken, undefined)) : Effect.void
      }),
      Effect.forever,
      Effect.forkScoped
    )
    const actor = yield* Actor
    const mine = profileOf(YOU, actor.id) // the person's own tabs (theirs alone on a team server)
    // Who drives: the person whose chat it is, or an owner or admin; anyone else who sees the chat only watches. A phone
    // drives only from a socket it opened signed (capabilities.ts, review S4): unsigned, it watches.
    const access = yield* store.chatAccess(chatId)
    const audit = yield* Audit
    const ownsIt = actor.role !== "member" || !access?.ownerId || access.ownerId === actor.id
    const who: Driver = {
      person: actor.id,
      mayControl: ownsIt && (actor.deviceKind !== "phone" || actor.signed === true),
      log: (taken) => run(audit.record(taken ? Actions.browserControlTaken : Actions.browserControlReturned, { target: { id: chatId, name: chatId }, actor: { type: "user", id: actor.id } }))
    }
    yield* b.attach(chatId, {
      person: actor.id,
      // Each watcher's own view of it: whether the holder is them, whether their pictures are hidden, whether they may drive.
      state: ({ holder, masked, ...s }) => run(send({ t: "state", ...s, yours: !holder || holder === actor.id, masked: masked && holder !== actor.id, mayControl: who.mayControl })),
      frame: sendFrame,
      act: (a) => run(send({ t: "act", ...a }))
    })
    const decoder = new TextDecoder()
    const take = (chunk: string | Uint8Array) => {
      const f = parsePanelFrame(typeof chunk === "string" ? chunk : decoder.decode(chunk))
      return f ? Effect.catch(applyPanelFrame(b, chatId, f, send, mine, who), (e) => send({ t: "error", message: e.message })) : Effect.void
    }
    yield* Effect.forever(Effect.flatMap(reader.pull, (chunks) => Effect.forEach(chunks, take, { discard: true }))).pipe(
      Effect.ignore,
      Effect.raceFirst(closeWhenEnded(write)) // device removed, session over, access changed: closed with the code
    )
    return HttpServerResponse.empty()
  }).pipe(Effect.scoped, Effect.orDie)
)
