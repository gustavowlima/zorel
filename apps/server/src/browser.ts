// The agents' browser (see docs: the chat's Browser panel). One headless Chromium for the whole server, opened on
// first use by Playwright over a pipe only the server holds (never a debugging port another process here could
// reach): the installed Google Chrome, else Microsoft Edge, else the Chromium bundled with the desktop app (or
// Playwright's own). Each agent browses in a context of its own (cookies, storage, logins apart from the others; the
// person's tabs in one more), saved encrypted under the data folder so a site signed into once stays signed in.
// Each chat has its own tabs; the agents drive them through the tools below (read the page as an accessibility
// snapshot with [ref=eN] handles, act on a ref), and the Browser panel watches the chat's active tab live (CDP
// screencast) and can take over: while a person holds the browser, every agent tool on that chat is refused.
import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { execFile } from "node:child_process"
import { dirname, join, sep } from "node:path"
import { type BrowserAct, type BrowserTab, PanelFrame, type PanelViewport } from "@zorel/contracts/browser"
import { Context, Effect, Layer, Option, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import type * as Playwright from "playwright-core"
import type { Browser, BrowserContext, CDPSession, Dialog, Page } from "playwright-core"

// playwright-core isn't compiled into the server binary: at run time it reads its own files (package.json,
// browsers.json) through __dirname, which `bun build --compile` freezes at the build machine's path, so the
// installed app crashed on the first browser use. The desktop app ships the package next to the server and
// names it in ZOREL_PLAYWRIGHT; in development it's the ordinary dependency.
const playwright = (): typeof Playwright => require(process.env.ZOREL_PLAYWRIGHT || "playwright-core")
import { DataDir } from "./chat.ts"
import { Actor } from "./access.ts"
import { scopedRun } from "./scoped-run.ts"
import { openScheme } from "./browser-guard.ts"
import { egressProxy } from "./egress-proxy.ts"
import { Actions, Audit } from "./audit.ts"
import { Store } from "./db.ts"
import { closeWhenEnded } from "./live-sessions.ts"
import { BROWSER_KEY, Secrets, seal as sealText, unseal as unsealText } from "./secrets.ts"

// Where to find a browser, in order: Google Chrome, Microsoft Edge (on every Windows), then Playwright's headless
// Chromium (PLAYWRIGHT_BROWSERS_PATH: the server image has it; the desktop app downloads it once, when neither of the
// others is installed: installChromium).
const CHANNELS = ["chrome", "msedge", undefined] as const
const IDLE_MS = 15 * 60 * 1000 // a browser nobody used or watched this long closes (logins are saved); reopens on use
const INSTALL_MS = 10 * 60 * 1000
export const ACTION_MS = 15_000
export const NAV_MS = 30_000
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
  userControl: boolean // a person holds the browser: agent tools are refused
  // who, for how long (a lease): `until` is when it ends unless the holder touches the page again; `notified` is the
  // last time the panels heard the new end (renewals are told at most every few seconds)
  // phone: the holder drew the page at the phone's size; it goes back to the computer's when the lease ends
  holder?: { person: string; log: (taken: boolean) => void; timer: ReturnType<typeof setTimeout>; until: number; notified: number; phone: boolean } | undefined
  sensitive: boolean // a password or card field has focus: only the holder gets the pictures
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
  readonly frame: (jpeg: Uint8Array) => void | Promise<void> // settles once sent (or dropped for a newer one)
  readonly act: (a: BrowserAct) => void
}

export class BrowserError extends Error {}
// A tab takes a viewport size; one that won't is logged (its panels then draw the size it really has).
const resizePage = (page: Page, size: { width: number; height: number }) =>
  page.setViewportSize(size).catch((e: unknown) => console.warn("[browser] a tab would not take its size:", e instanceof Error ? e.message : e))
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

type State = Awaited<ReturnType<BrowserContext["storageState"]>>

// Saved logins: AES-256-GCM with a key from the system keychain, so the file alone (readable by anything that can
// read the data folder, agents included) gives nothing away.
export const seal = (key: Buffer, state: State) => sealText(key, JSON.stringify(state))
export const unseal = (key: Buffer, bytes: Buffer): State => JSON.parse(unsealText(key, bytes)) as State

// The first browser that starts, in CHANNELS order; with none, Playwright's Chromium is downloaded once and started.
// Behind a proxy nothing goes around it: loopback too (Playwright's default), and no UDP from WebRTC.
async function launch(proxy?: string): Promise<Browser> {
  const first = async () => {
    let last: unknown
    for (const channel of CHANNELS) {
      try {
        return await playwright().chromium.launch({ headless: true, ...(channel && { channel }), ...(proxy && { proxy: { server: proxy }, args: ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp"] }) })
      } catch (e) {
        last = e
      }
    }
    throw last
  }
  try {
    return await first()
  } catch {
    installing ??= installChromium().finally(() => (installing = undefined))
    await installing
    return first().catch((e: unknown) => {
      throw new BrowserError(`No browser to run: install Google Chrome. (${e instanceof Error ? e.message.split("\n")[0] : e})`)
    })
  }
}
let installing: Promise<void> | undefined

// Playwright's headless Chromium into PLAYWRIGHT_BROWSERS_PATH, with its own installer. A compiled server runs it as
// Bun itself (BUN_BE_BUN), so this works in the desktop app without a separate Bun.
function installChromium(): Promise<void> {
  const pkg = require.resolve(join(process.env.ZOREL_PLAYWRIGHT || "playwright-core", "package.json"))
  console.info("browser: neither Chrome nor Edge found, downloading Chromium (once)")
  return new Promise((done, fail) =>
    execFile(process.execPath, [join(dirname(pkg), "cli.js"), "install", "chromium-headless-shell"], { env: { ...process.env, BUN_BE_BUN: "1" }, timeout: INSTALL_MS }, (e, _out, err) =>
      e ? fail(new BrowserError(`Couldn't download a browser: ${String(err || e.message).split("\n")[0]}`)) : done()
    )
  )
}

export class Browsers {
  private browser: Promise<Browser> | undefined
  private contexts = new Map<string, Promise<BrowserContext>>()
  private chats = new Map<string, ChatBrowser>()
  private readonly casts = new Map<string, { page: Page; cdp: CDPSession }>() // each watched chat's live view
  private readonly watching = new Map<string, Promise<void>>() // one change of a chat's live view at a time

  private lastUse = Date.now()
  private readonly idle: ReturnType<typeof setInterval>

  constructor(
    private readonly stateDir: string,
    private readonly key: Buffer,
    private readonly proxy?: string // a team server's: the only way out, which doesn't reach the host's own network (egress-proxy.ts)
  ) {
    // A downloaded Chromium lives with the data (the desktop app ships none); set before playwright first loads.
    process.env.PLAYWRIGHT_BROWSERS_PATH ??= join(stateDir, "..", "engine")
    this.idle = setInterval(() => void this.sleepIfIdle(), 60_000)
    this.idle.unref?.()
  }

  // Unused and unwatched for IDLE_MS: logins saved, the browser closed (its memory back). The next use reopens it.
  private async sleepIfIdle() {
    if (!this.browser || Date.now() - this.lastUse < IDLE_MS) return
    if ([...this.chats.values()].some((c) => c.watchers.size || c.userControl)) return
    for (const profile of this.contexts.keys()) await this.save(profile)
    const browser = await this.browser.catch(() => undefined)
    this.browser = undefined
    this.contexts.clear()
    this.casts.clear()
    for (const c of this.chats.values()) {
      c.tabs.clear()
      c.profiles.clear()
      c.active = undefined
      c.lastFrame = undefined
    }
    await browser?.close().catch(() => undefined)
  }

  // Opened on first use and shared by every context.
  private open(): Promise<Browser> {
    this.lastUse = Date.now()
    this.browser ??= launch(this.proxy).catch((e) => {
      this.browser = undefined
      throw e
    })
    return this.browser
  }

  private file = (profile: string) => join(this.stateDir, `${profile}.bin`)

  // A profile's context, with its saved logins (a file that no longer decrypts starts empty).
  private context(profile: string): Promise<BrowserContext> {
    let ctx = this.contexts.get(profile)
    if (!ctx) {
      ctx = (async () => {
        const browser = await this.open()
        let storageState: State | undefined
        try {
          if (existsSync(this.file(profile))) storageState = unseal(this.key, readFileSync(this.file(profile)))
        } catch (e) {
          console.warn(`browser: saved logins of ${profile} not readable, starting empty`, e instanceof Error ? e.message : e)
        }
        const made = await browser.newContext({ viewport: VIEWPORT, acceptDownloads: false, ...(storageState && { storageState }) })
        await made.exposeBinding("__zorelFocus", ({ page }, on: unknown) => this.focus(page, on === true))
        await made.addInitScript(FOCUS_SCRIPT)
        // Where a request goes is the proxy's to decide; what never goes through it (file:) isn't asked for.
        if (this.proxy) await made.route("**/*", (route) => (openScheme(route.request().url()) ? route.continue() : route.abort("blockedbyclient")))
        return made
      })()
      ctx.catch(() => this.contexts.delete(profile))
      this.contexts.set(profile, ctx)
    }
    return ctx
  }

  // Writes a profile's logins (after the agent acted, after a person, at exit).
  async save(profile: string) {
    const ctx = await this.contexts.get(profile)?.catch(() => undefined)
    if (!ctx) return
    const state = await ctx.storageState({ indexedDB: true }).catch(() => undefined)
    if (!state) return
    mkdirSync(this.stateDir, { recursive: true })
    // A whole file or none: a crash mid-write must not lose the profile's sign-ins.
    const tmp = `${this.file(profile)}.${randomBytes(4).toString("hex")}.tmp`
    writeFileSync(tmp, seal(this.key, state), { mode: 0o600 })
    renameSync(tmp, this.file(profile))
  }

  /** Signs a profile out of one site: the cookies sent to it and what it stored. Its open pages there load again, signed out. */
  async forgetSite(profile: string, origin: string) {
    if (!this.contexts.has(profile) && !existsSync(this.file(profile))) return // never used: nothing to forget
    this.lastUse = Date.now()
    const ctx = await this.context(profile)
    for (const { name, domain, path } of await ctx.cookies(origin)) await ctx.clearCookies({ name, domain, path })
    const open = ctx.pages().filter((p) => URL.parse(p.url())?.origin === origin)
    const page = open[0] ?? (await ctx.newPage())
    const cdp = await ctx.newCDPSession(page)
    await cdp.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" })
    await cdp.detach()
    if (!open.length) await page.close()
    await Promise.all(open.map((p) => p.reload({ timeout: NAV_MS, waitUntil: "domcontentloaded" }).catch(() => undefined)))
    await this.save(profile)
  }

  private chat(chatId: string): ChatBrowser {
    let c = this.chats.get(chatId)
    if (!c) {
      c = { tabs: new Map(), profiles: new Map(), active: undefined, userControl: false, sensitive: false, loading: new Map(), watchers: new Set(), notices: 0, dialogs: [], actor: null }
      this.chats.set(chatId, c)
    }
    return c
  }

  async tabs(chatId: string): Promise<TabInfo[]> {
    const c = this.chat(chatId)
    return Promise.all(
      [...c.tabs].map(async ([id, page]) => {
        const { back, forward } = await this.history(page)
        return { id, url: page.url(), title: await page.title().catch(() => ""), active: id === c.active, owner: c.profiles.get(id) ?? YOU, canGoBack: back, canGoForward: forward, loading: (c.loading.get(id) ?? 0) > 0 }
      })
    )
  }

  // Whether a tab's history has a page before and after the current one (Chrome's own history, read over CDP).
  private async history(page: Page): Promise<{ back: boolean; forward: boolean }> {
    const cdp = await page.context().newCDPSession(page).catch(() => undefined)
    if (!cdp) return { back: false, forward: false }
    try {
      const h = (await cdp.send("Page.getNavigationHistory")) as { currentIndex: number; entries: unknown[] }
      return { back: h.currentIndex > 0, forward: h.currentIndex < h.entries.length - 1 }
    } catch {
      return { back: false, forward: false }
    } finally {
      await cdp.detach().catch(() => undefined)
    }
  }

  // Whether a browser (a profile) is one of this chat's: a person may open tabs in it (to sign in for that agent).
  // The person's own browser (theirs alone on a team server), or one of the chat's agents'.
  owns(chatId: string, profile: string, mine = YOU) {
    return profile === mine || (!profile.startsWith(YOU) && [...this.chat(chatId).profiles.values()].includes(profile))
  }

  // A small picture of each browser in the chat (its shown tab, else its latest one), for the panel's cards: taken
  // by Chrome at a third of the size, so a card's preview is a few KB, not a full frame.
  async previews(chatId: string, scale = 0.3): Promise<Record<string, string>> {
    const c = this.chat(chatId)
    // Each browser's picture: its shown tab, else its newest.
    const pick = new Map<string, Page>()
    for (const [id, page] of c.tabs) {
      const owner = c.profiles.get(id) ?? YOU
      if (c.profiles.get(c.active ?? "") !== owner || id === c.active) pick.set(owner, page)
    }
    const out: Record<string, string> = {}
    await Promise.all(
      [...pick].map(async ([owner, page]) => {
        const cdp = await page.context().newCDPSession(page).catch(() => undefined)
        if (!cdp) return
        const size = page.viewportSize() ?? VIEWPORT // the page's size now: a phone's while its holder sees one
        const shot = (await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 55, clip: { x: 0, y: 0, width: size.width, height: size.height, scale } }).catch(() => undefined)) as { data: string } | undefined
        await cdp.detach().catch(() => undefined)
        if (shot) out[owner] = shot.data
      })
    )
    return out
  }

  // Tells the chat's panels what changed (tabs, titles, control).
  private async notify(chatId: string) {
    const c = this.chat(chatId)
    if (!c.watchers.size) return
    // Reading the tabs takes a moment. One that a newer change overtook is dropped: sent late, it would bring back a tab
    // that has closed since.
    const turn = ++c.notices
    const tabs = await this.tabs(chatId)
    if (turn !== c.notices) return
    const viewport: PanelViewport = c.holder?.phone ? "phone" : "desktop"
    const state = { tabs, userControl: c.userControl, holder: c.holder?.person, masked: c.sensitive, leaseEndsAt: c.holder?.until ?? null, viewport }
    for (const w of c.watchers) w.state(state)
  }

  async newTab(chatId: string, url?: string, profile = profileOf(undefined)): Promise<string> {
    const to = url && webUrl(url) // before any tab opens
    const page = await (await this.context(profile)).newPage()
    const id = await this.adopt(chatId, page, profile)
    if (to) await page.goto(to, { timeout: NAV_MS, waitUntil: "domcontentloaded" }).catch(() => undefined)
    return id
  }

  // A page joins the chat as its active tab (a new one, or a popup a page opened: same profile).
  private async adopt(chatId: string, page: Page, profile: string): Promise<string> {
    const id = crypto.randomUUID()
    const c = this.chat(chatId)
    c.tabs.set(id, page)
    c.profiles.set(id, profile)
    if (c.holder?.phone) void resizePage(page, PHONE_VIEWPORT) // a tab opened while the person sees a phone
    c.active = id
    const changed = () => void this.notify(chatId)
    page.on("framenavigated", (f) => f === page.mainFrame() && changed())
    page.on("load", changed)
    page.on("popup", (popup) => void this.adopt(chatId, popup, profile))
    page.on("dialog", (d) => void this.dialog(chatId, d))
    // Frames still loading, from Chrome's own events: a tab shows as loading while the count is above zero. The panels
    // hear only when it changes between idle and loading.
    const cdp = await page.context().newCDPSession(page).catch(() => undefined)
    if (cdp) {
      await cdp.send("Page.enable").catch(() => undefined)
      const bump = (d: number) => {
        const before = (c.loading.get(id) ?? 0) > 0
        const now = Math.max(0, (c.loading.get(id) ?? 0) + d)
        c.loading.set(id, now)
        if (before !== (now > 0)) changed()
      }
      cdp.on("Page.frameStartedLoading", () => bump(1))
      cdp.on("Page.frameStoppedLoading", () => bump(-1))
    }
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
      void cdp?.detach().catch(() => undefined)
      void this.watch(chatId)
      changed()
    })
    await this.watch(chatId)
    changed()
    return id
  }

  // A page's alert/confirm/prompt never blocks the agent: it is answered (dismissed unless the agent asked to
  // accept the next one with browser_dialog) and reported in the next tool result.
  private async dialog(chatId: string, d: Dialog) {
    const c = this.chat(chatId)
    // While a person holds the browser the dialog is theirs: the agent's next-dialog rule waits, and nothing is reported.
    if (c.userControl) return void (await d.dismiss().catch(() => undefined))
    const how = c.nextDialog
    c.nextDialog = undefined
    if (how?.accept) await d.accept(how.text).catch(() => undefined)
    else await d.dismiss().catch(() => undefined)
    c.dialogs.push(`${d.type()} "${d.message().slice(0, 300)}" → ${how?.accept ? "accepted" : "dismissed"}`)
  }
  setNextDialog(chatId: string, accept: boolean, text?: string) {
    this.chat(chatId).nextDialog = { accept, text }
  }
  takeDialogs(chatId: string): string[] {
    const c = this.chat(chatId)
    return c.dialogs.splice(0)
  }

  // The active tab, opening one in this profile when the chat has none.
  async page(chatId: string, tabId?: string, profile?: string): Promise<Page> {
    this.lastUse = Date.now()
    const c = this.chat(chatId)
    if (tabId) {
      const p = c.tabs.get(tabId)
      if (!p) throw new BrowserError(`No tab ${tabId} in this chat. Call browser_tabs to list them.`)
      return p
    }
    // An agent works in tabs of its own context only: never the person's (signed in as them) or another agent's.
    const own = (id: string | undefined) => !!id && c.tabs.has(id) && (!profile || c.profiles.get(id) === profile)
    if (!own(c.active)) {
      const mine = [...c.tabs.keys()].find(own)
      if (mine) await this.select(chatId, mine)
      else await this.newTab(chatId, undefined, profile).then((id) => this.select(chatId, id))
    }
    return c.tabs.get(c.active!)!
  }

  // A tab an agent names (browser_tabs select/close) must be one of its own.
  ownTab(chatId: string, tabId: string, profile: string) {
    const c = this.chat(chatId)
    if (!c.tabs.has(tabId)) throw new BrowserError(`No tab ${tabId} in this chat. Call browser_tabs to list them.`)
    if (c.profiles.get(tabId) !== profile) throw new BrowserError("That tab isn't yours: it belongs to the user or another agent.")
  }

  held(chatId: string) {
    return this.chat(chatId).userControl
  }

  // A secret field has focus and this person doesn't hold the browser: no picture of it for them.
  hiddenFrom(chatId: string, person: string) {
    const c = this.chat(chatId)
    return c.sensitive && c.holder?.person !== person
  }

  // Whose context the chat's active tab lives in.
  activeProfile(chatId: string): string | undefined {
    const c = this.chat(chatId)
    return c.active ? c.profiles.get(c.active) : undefined
  }

  async select(chatId: string, tabId: string) {
    const c = this.chat(chatId)
    if (!c.tabs.has(tabId)) throw new BrowserError(`No tab ${tabId} in this chat.`)
    c.active = tabId
    await this.watch(chatId)
    await this.notify(chatId)
  }

  async closeTab(chatId: string, tabId: string) {
    await this.chat(chatId).tabs.get(tabId)?.close()
  }

  // Agent tools pass here first: a person holding the browser blocks them.
  guard(chatId: string) {
    if (this.chat(chatId).userControl) throw new BrowserError("A person has control of the browser right now. Wait for them to hand it back, then read the page again.")
  }

  // A secret field took or lost focus in one of the chats' pages (FOCUS_SCRIPT). Only the active tab is shown.
  private focus(page: Page, on: boolean) {
    for (const [chatId, c] of this.chats) {
      if (c.active && c.tabs.get(c.active) === page && c.sensitive !== on) {
        c.sensitive = on
        void this.notify(chatId)
      }
    }
  }

  // Whose tool runs now in this chat (runBrowserTool), and what it does: sent to the chat's panels as it happens.
  setActor(chatId: string, agentId: string | null) {
    this.chat(chatId).actor = agentId
  }

  act(chatId: string, a: Omit<BrowserAct, "agentId" | "at">) {
    const c = this.chat(chatId)
    const next: BrowserAct = { ...a, agentId: c.actor, at: Date.now() }
    // The cursor stays where the agent last pointed until it points elsewhere.
    c.lastAct = next.x === undefined && c.lastAct?.agentId === next.agentId ? { ...next, x: c.lastAct.x, y: c.lastAct.y } : next
    for (const w of c.watchers) w.act(c.lastAct)
  }

  // The person's view of the page: the phone's size while they hold control and chose it. The tabs take the size before
  // the state says so, so the panels never draw a size the tabs don't have. A lease that ends meanwhile undoes it.
  async takeViewport(chatId: string, by: { person: string }) {
    const c = this.chat(chatId)
    if (c.holder?.person !== by.person) throw new BrowserError("Take control first.")
    if (c.holder.phone) return
    await this.resize(chatId, PHONE_VIEWPORT)
    if (c.holder?.person === by.person) {
      c.holder.phone = true
      void this.notify(chatId)
    } else await this.resize(chatId, VIEWPORT)
  }

  // The person hands their view back to the computer's size. Control ending does the same (setControl), so the agent's
  // clicks, which are mapped with VIEWPORT, always land where they aim.
  async releaseViewport(chatId: string, by: { person: string }) {
    const c = this.chat(chatId)
    if (c.holder?.person !== by.person || !c.holder.phone) return
    await this.resize(chatId, VIEWPORT)
    if (c.holder?.person === by.person) c.holder.phone = false
    void this.notify(chatId)
  }

  // Every tab of the chat takes the size.
  private async resize(chatId: string, size: { width: number; height: number }) {
    await Promise.all([...this.chat(chatId).tabs.values()].map((page) => resizePage(page, size)))
  }

  watched(chatId: string) {
    return this.chat(chatId).watchers.size > 0
  }

  // A person takes control (or keeps it: each input renews the lease) or hands it back. One holder at a time: someone
  // else's input while the lease lasts is refused. `log` records taking and returning (the activity log).
  setControl(chatId: string, user: boolean, by?: { person: string; log?: (taken: boolean) => void }) {
    const c = this.chat(chatId)
    if (user && by && c.holder && c.holder.person !== by.person) throw new BrowserError("Someone else has control of this browser.")
    if (c.userControl && !user) void this.save(this.activeProfile(chatId) ?? YOU) // what they signed into stays
    if (c.holder) clearTimeout(c.holder.timer)
    const log = c.holder?.log ?? by?.log ?? (() => {})
    if (user && by) {
      if (!c.holder) log(true)
      const now = Date.now()
      const notified = c.holder?.notified ?? now // a renewal keeps when the panels last heard, so they hear it again in time
      const phone = c.holder?.phone ?? false // a renewal keeps the view the holder chose
      c.holder = { person: by.person, log, timer: setTimeout(() => this.setControl(chatId, false), LEASE_MS), until: now + LEASE_MS, notified, phone }
    } else if (!user) {
      if (c.holder) c.holder.log(false)
      const phone = c.holder?.phone
      c.holder = undefined
      // Control ends (handed back, or the lease ran out): the page goes back to the size the agent works at.
      if (phone) void this.resize(chatId, VIEWPORT)
    }
    const changed = c.userControl !== user
    c.userControl = user
    if (changed || !user) void this.notify(chatId)
    // Each input renews the lease: the panels hear the new end at most every LEASE_NOTIFY_MS, not on every key.
    else if (c.holder && Date.now() - c.holder.notified >= LEASE_NOTIFY_MS) {
      c.holder.notified = Date.now()
      void this.notify(chatId)
    }
  }

  // ---------- live view ----------

  async attach(chatId: string, w: Watcher): Promise<() => void> {
    this.lastUse = Date.now()
    const c = this.chat(chatId)
    c.watchers.add(w)
    await this.watch(chatId)
    await this.notify(chatId)
    if (c.lastFrame) w.frame(c.lastFrame)
    if (c.lastAct && Date.now() - c.lastAct.at < ACT_FRESH_MS) w.act(c.lastAct)
    return () => {
      c.watchers.delete(w)
      // The holder's last panel gone (closed, the window left, the connection dropped): the browser goes back to the agents.
      const holderLeft = !!c.holder && ![...c.watchers].some((x) => x.person === c.holder?.person)
      if (c.userControl && (holderLeft || !c.watchers.size)) this.setControl(chatId, false)
      void this.watch(chatId)
    }
  }

  // Screencasts the active tab of each chat a panel watches. Changes queue per chat, so two at once (a tab opening
  // while a panel attaches) never leave a second CDP session behind.
  private watch(chatId: string): Promise<void> {
    const next = (this.watching.get(chatId) ?? Promise.resolve()).then(() => this.rewatch(chatId)).catch(() => undefined)
    this.watching.set(chatId, next)
    return next
  }
  private async rewatch(chatId: string) {
    const c = this.chat(chatId)
    const page = c.watchers.size && c.active ? c.tabs.get(c.active) : undefined
    const current = this.casts.get(chatId)
    if (current?.page === page) return
    if (current) {
      this.casts.delete(chatId)
      await current.cdp.send("Page.stopScreencast").catch(() => undefined)
      await current.cdp.detach().catch(() => undefined)
    }
    if (!page) return
    const cdp = await page.context().newCDPSession(page)
    this.casts.set(chatId, { page, cdp })
    cdp.on("Page.screencastFrame", (f) => {
      const jpeg = Buffer.from(f.data, "base64")
      // A secret field in focus: only the holder sees the page move; the others keep the picture from before.
      const to = [...c.watchers].filter((w) => !c.sensitive || (c.holder && w.person === c.holder.person))
      if (!c.sensitive) c.lastFrame = jpeg
      // The next frame comes once the watchers took this one: a slow connection slows Chrome, not a queue.
      void Promise.race([Promise.all(to.map((w) => w.frame(jpeg))), Bun.sleep(ACK_WAIT_MS)]).then(() => cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => undefined))
    })
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 70, maxWidth: VIEWPORT.width, maxHeight: VIEWPORT.height, everyNthFrame: 1 }).catch(() => undefined)
  }

  async close() {
    clearInterval(this.idle)
    for (const profile of this.contexts.keys()) await this.save(profile)
    const browser = await this.browser?.catch(() => undefined)
    await browser?.close().catch(() => undefined)
  }
}

const normalizeUrl = (url: string) => (/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`)
// Agents browse the web only: file:, chrome:, view-source: and the like would read this computer without asking.
const WEB = /^https?:\/\//i
export const webUrl = (url: string) => {
  const u = normalizeUrl(url)
  if (!WEB.test(u)) throw new BrowserError("Only http and https addresses.")
  return u
}

export class BrowserService extends Context.Service<BrowserService, Browsers>()("BrowserService") {
  static layer = Layer.effect(
    BrowserService,
    Effect.gen(function* () {
      const dataDir = yield* DataDir
      const secrets = yield* Secrets
      // The key the saved logins are sealed with: made once, kept in the keychain.
      if (!secrets.get(BROWSER_KEY)) yield* Effect.promise(() => secrets.set(BROWSER_KEY, randomBytes(32).toString("hex")))
      const key = Buffer.from(secrets.get(BROWSER_KEY)!, "hex")
      const proxy = process.env.ZOREL_SERVER === "1" ? yield* egressProxy() : undefined
      return yield* Effect.acquireRelease(
        Effect.sync(() => new Browsers(join(dataDir, "browser", "state"), key, proxy)),
        (b) => Effect.promise(() => b.close())
      )
    })
  )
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
async function applyPanelFrame(b: Browsers, chatId: string, f: PanelFrame, reply: (msg: object) => void, mine = YOU, who: Driver = LOCAL_DRIVER) {
  if (f.t === "view") return b.select(chatId, f.id)
  if (f.t === "previews") return reply({ t: "previews", previews: b.hiddenFrom(chatId, who.person) ? {} : await b.previews(chatId) })
  if (!who.mayControl) return reply({ t: "error", message: "watch_only" })
  if (f.t === "release") return b.setControl(chatId, false)
  if (f.t === "take") return b.setControl(chatId, true, who) // Assumir: control without touching the page
  if (f.t === "viewport") return f.size === "phone" ? b.takeViewport(chatId, who) : b.releaseViewport(chatId, who)
  const into = (owner: string | undefined) => (owner && b.owns(chatId, owner, mine) ? owner : mine)
  if (f.t === "open") {
    const url = normalizeUrl(f.url.trim())
    return void (WEB.test(url) && (await b.newTab(chatId, url, into(f.owner)).then((id) => b.select(chatId, id))))
  }
  b.setControl(chatId, true, who)
  if (f.t === "newtab") return void (await b.newTab(chatId, undefined, into(f.owner)))
  if (f.t === "tab") return b.select(chatId, f.id)
  if (f.t === "close") return b.closeTab(chatId, f.id)
  // A person drives the tab they're looking at, in whichever browser it is (an agent's: to sign in for it); with no
  // tab yet, one of their own.
  const page = await b.page(chatId, undefined, b.activeProfile(chatId) ?? mine)
  const at = (x: number, y: number) => ({ x: x * VIEWPORT.width, y: y * VIEWPORT.height })
  switch (f.t) {
    case "click": {
      const p = at(f.x, f.y)
      return page.mouse.click(p.x, p.y, { button: f.button ?? "left", clickCount: f.clicks ?? 1 })
    }
    case "wheel": {
      const p = at(f.x, f.y)
      await page.mouse.move(p.x, p.y)
      return page.mouse.wheel(f.dx, f.dy)
    }
    case "key":
      return page.keyboard.press(f.key)
    case "text":
      return page.keyboard.insertText(f.text)
    case "nav": {
      const url = normalizeUrl(f.url.trim())
      if (WEB.test(url)) await page.goto(url, { timeout: NAV_MS, waitUntil: "domcontentloaded" })
      return
    }
    case "back":
      return void (await page.goBack({ timeout: NAV_MS }).catch(() => undefined))
    case "forward":
      return void (await page.goForward({ timeout: NAV_MS }).catch(() => undefined))
    case "reload":
      return void (await page.reload({ timeout: NAV_MS }).catch(() => undefined))
  }
}

// GET /api/browser/picture?chat=…&owner=… : one browser's picture now (JPEG), for the browser card in a reply; 204
// when that browser has no tab. Behind the same session check as the rest of /api.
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
    const shot = (yield* Effect.promise(() => b.previews(chatId, CARD_SCALE).catch(() => ({}) as Record<string, string>)))[owner]
    if (!shot) return HttpServerResponse.empty({ status: 204 })
    return HttpServerResponse.uint8Array(Buffer.from(shot, "base64"), { contentType: "image/jpeg", headers: { "cache-control": "no-store" } })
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
    // A slow panel gets the newest frame, never a queue: while one is being written, only the latest waits.
    let writing = false
    let waiting: Uint8Array | undefined
    let dropped: (() => void) | undefined
    const sendFrame = (jpeg: Uint8Array): Promise<void> =>
      new Promise((done) => {
        if (writing) {
          dropped?.() // the one waiting is old now
          waiting = jpeg
          dropped = done
          return
        }
        writing = true
        run(
          write(jpeg).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                writing = false
                done()
                const next = waiting
                const nextDone = dropped
                waiting = undefined
                dropped = undefined
                if (next) void sendFrame(next).then(nextDone)
              })
            )
          )
        )
      })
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
    const detach = yield* Effect.promise(() =>
      b.attach(chatId, {
        person: actor.id,
        // Each watcher's own view of it: whether the holder is them, whether their pictures are hidden, whether they may drive.
        state: ({ holder, masked, ...s }) => run(write(JSON.stringify({ t: "state", ...s, yours: !holder || holder === actor.id, masked: masked && holder !== actor.id, mayControl: who.mayControl }))),
        frame: (jpeg) => sendFrame(jpeg),
        act: (a) => run(write(JSON.stringify({ t: "act", ...a })))
      })
    )
    const decoder = new TextDecoder()
    yield* Effect.forever(
      Effect.flatMap(reader.pull, (chunks) =>
        Effect.promise(async () => {
          for (const chunk of chunks) {
            const f = parsePanelFrame(typeof chunk === "string" ? chunk : decoder.decode(chunk))
            if (f) await applyPanelFrame(b, chatId, f, (msg) => run(write(JSON.stringify(msg))), mine, who).catch((e: unknown) => run(write(JSON.stringify({ t: "error", message: e instanceof Error ? e.message.split("\n")[0] : String(e) }))))
          }
        })
      )
    ).pipe(
      Effect.ignore,
      Effect.raceFirst(closeWhenEnded(write)), // device removed, session over, access changed: closed with the code
      Effect.ensuring(Effect.sync(detach))
    )
    return HttpServerResponse.empty()
  }).pipe(Effect.scoped, Effect.orDie)
)
