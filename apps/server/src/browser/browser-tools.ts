// The agents' browser tools: what each tool does on the chat's browser (browser.ts), the list the model sees, and the
// steps that show it in the chat. The service itself (pages, control, what the panels see) stays in browser.ts.
import { existsSync, realpathSync } from "node:fs"
import { resolve, sep } from "node:path"
import type { Page } from "playwright-core"
import { Effect } from "effect"
import { ACTION_MS, AIM_MS, type Browsers, BrowserError, isSecretField, NAV_MS, type PageFailed, profileOf, quiet, use, VIEWPORT, webUrl } from "./browser"
import { str } from "#server/connectors/tools"

// ---------- the agents' tools ----------

export const BROWSER_TOOLS = [
  {
    name: "browser_navigate",
    // The step in words, for the chat's activity and an approval card.
    title: (a: Record<string, unknown>) => `Open ${str(a.url)}`,
    description: "Open a URL in the chat's browser (the active tab; opens one if none). Returns the page title and URL; call browser_snapshot to read it.",
    inputSchema: { properties: { url: { type: "string" } }, required: ["url"] },
    writes: true
  },
  {
    name: "browser_snapshot",
    title: () => "Read the page",
    description:
      "Read the active tab as an accessibility tree. Each element has a [ref=eN] handle for browser_click / browser_type. Refs are valid until the page changes; read again after acting.",
    inputSchema: { properties: {} },
    writes: false
  },
  {
    name: "browser_click",
    title: (a: Record<string, unknown>) => `Click ${str(a.element) || str(a.ref)}`,
    description: "Click the element with this ref (from the last browser_snapshot). Returns the page title and URL.",
    inputSchema: { properties: { ref: { type: "string" }, element: { type: "string", description: "what it is, in words, for the user" } }, required: ["ref"] },
    writes: true
  },
  {
    name: "browser_type",
    title: (a: Record<string, unknown>) => `Type into ${str(a.ref)}`,
    description: "Replace the text of the field with this ref; submit=true presses Enter after.",
    inputSchema: { properties: { ref: { type: "string" }, text: { type: "string" }, submit: { type: "boolean" } }, required: ["ref", "text"] },
    writes: true
  },
  {
    name: "browser_press",
    title: (a: Record<string, unknown>) => `Press ${str(a.key)}`,
    description: "Press a key or chord in the active tab (Enter, Escape, ArrowDown, Control+A…).",
    inputSchema: { properties: { key: { type: "string" } }, required: ["key"] },
    writes: true
  },
  {
    name: "browser_wait",
    title: (a: Record<string, unknown>) => (str(a.text) ? `Wait for "${str(a.text)}"` : "Wait"),
    description: "Wait until some text shows on the page (up to 15 s), or for a number of seconds (up to 10).",
    inputSchema: { properties: { text: { type: "string" }, seconds: { type: "number" } } },
    writes: false
  },
  {
    name: "browser_tabs",
    title: () => "Browser tabs",
    description: "Manage the chat's tabs: list (default), new (optionally with url), select, or close (by id). Pages stay open between turns.",
    inputSchema: { properties: { action: { type: "string", enum: ["list", "new", "select", "close"] }, id: { type: "string" }, url: { type: "string" } } },
    writes: false
  },
  {
    name: "browser_back",
    title: () => "Go back",
    description: "Go back in the active tab's history.",
    inputSchema: { properties: {} },
    writes: true
  },
  {
    name: "browser_hover",
    title: (a: Record<string, unknown>) => `Hover ${str(a.ref)}`,
    description: "Move the pointer over the element with this ref (menus, tooltips).",
    inputSchema: { properties: { ref: { type: "string" } }, required: ["ref"] },
    writes: false
  },
  {
    name: "browser_select",
    title: (a: Record<string, unknown>) => `Choose an option in ${str(a.ref)}`,
    description: "Choose option(s) of the <select> with this ref, by value or label.",
    inputSchema: { properties: { ref: { type: "string" }, values: { type: "array", items: { type: "string" } } }, required: ["ref", "values"] },
    writes: true
  },
  {
    name: "browser_scroll",
    title: () => "Scroll",
    description: "Scroll the active tab by dy pixels (negative goes up); read again with browser_snapshot.",
    inputSchema: { properties: { dy: { type: "number" } }, required: ["dy"] },
    writes: false
  },
  {
    name: "browser_upload",
    title: (a: Record<string, unknown>) => `Upload ${Array.isArray(a.paths) ? a.paths.join(", ") : "files"}`,
    description: "Put files from the chat's folder into the file input (or the button that opens a file picker) with this ref. paths: relative to the chat's folder.",
    inputSchema: { properties: { ref: { type: "string" }, paths: { type: "array", items: { type: "string" } } }, required: ["ref", "paths"] },
    writes: true
  },
  {
    name: "browser_dialog",
    title: (a: Record<string, unknown>) => (a.accept === true ? "Accept the next dialog" : "Dismiss the next dialog"),
    description: "Alerts, confirms and prompts are dismissed and reported in your next result. Call this to accept the NEXT one instead (text: a prompt's answer).",
    inputSchema: { properties: { accept: { type: "boolean" }, text: { type: "string" } }, required: ["accept"] },
    writes: false
  },
  {
    name: "browser_run",
    title: (a: Record<string, unknown>) => `Run ${Array.isArray(a.steps) ? a.steps.length : 0} browser steps`,
    description:
      "Do several steps in one call and get the page back once (fewer round trips than one tool per step). steps: up to 20 of {navigate:url} | {click:ref} | {type:ref, text, submit?} | {press:key} | {hover:ref} | {select:ref, values} | {scroll:dy} | {wait:text|seconds}. Stops at the first step that fails, saying which.",
    inputSchema: { properties: { steps: { type: "array", maxItems: 20, items: { type: "object" } } }, required: ["steps"] },
    writes: true
  }
] as const

export type BrowserToolName = (typeof BROWSER_TOOLS)[number]["name"]

const pageLine = (page: Page) => Effect.map(quiet(() => page.title()), (title) => `${title || "(untitled)"} — ${page.url()}`)

/**
 * One tool call on the chat's browser; the text the model gets back (with any dialog the page opened meanwhile).
 * root: the chat's folder (uploads come only from inside it). profile: whose context a tab the agent opens uses.
 */
export const runBrowserTool = Effect.fn("browser.tool")(function* (b: Browsers, chatId: string, name: BrowserToolName, args: Record<string, unknown>, root?: string, profile?: string, agentId: string | null = null) {
  yield* b.guard(chatId)
  b.setActor(chatId, agentId)
  const text = yield* Effect.ensuring(browserStep(b, chatId, name, args, root, profile), Effect.sync(() => b.act(chatId, { tool: name, done: true })))
  if (BROWSER_TOOLS.find((t) => t.name === name)?.writes) yield* b.keep(b.activeProfile(chatId) ?? profileOf(undefined)) // a sign-in it just did stays
  const dialogs = b.takeDialogs(chatId)
  return dialogs.length ? `${text}\nDialogs: ${dialogs.join("; ")}` : text
})

// A browser_run step to the tool it stands for.
export function stepOf(step: Record<string, unknown>): { name: BrowserToolName; args: Record<string, unknown> } | undefined {
  if (typeof step.navigate === "string") return { name: "browser_navigate", args: { url: step.navigate } }
  if (typeof step.click === "string") return { name: "browser_click", args: { ref: step.click } }
  if (typeof step.type === "string") return { name: "browser_type", args: { ref: step.type, text: step.text, submit: step.submit } }
  if (typeof step.press === "string") return { name: "browser_press", args: { key: step.press } }
  if (typeof step.hover === "string") return { name: "browser_hover", args: { ref: step.hover } }
  if (typeof step.select === "string") return { name: "browser_select", args: { ref: step.select, values: step.values } }
  if (typeof step.scroll === "number") return { name: "browser_scroll", args: { dy: step.scroll } }
  if (typeof step.wait === "string") return { name: "browser_wait", args: { text: step.wait } }
  if (typeof step.wait === "number") return { name: "browser_wait", args: { seconds: step.wait } }
  return undefined
}

// What an action is about, for the panel (never what's typed).
const ABOUT: Partial<Record<BrowserToolName, (args: Record<string, unknown>) => string>> = {
  browser_navigate: (a) => str(a.url),
  browser_press: (a) => str(a.key),
  browser_wait: (a) => str(a.text) || `${Number(a.seconds) || 1} s`,
  browser_tabs: (a) => str(a.action) || "list"
}

// The element's name as a person reads it: its label, placeholder, title or text.
const nameOf = (el: Element) =>
  (el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("title") || (el as HTMLInputElement).labels?.[0]?.textContent || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 80)

// The real names of what an action would commit to, read from the page (never the agent's own label): the element
// a click lands on, the submit button of the form a typed Enter or a pressed Enter would send. browserRoute tests
// them against RISKY, for browser_run's steps too.
export const actionNames = Effect.fnUntraced(function* (b: Browsers, chatId: string, name: BrowserToolName, args: Record<string, unknown>, profile?: string) {
  const steps = name === "browser_run" ? (Array.isArray(args.steps) ? args.steps : []).slice(0, 20).flatMap((raw) => stepOf((raw ?? {}) as Record<string, unknown>) ?? []) : [{ name, args }]
  if (!steps.some((s) => s.name === "browser_click" || s.name === "browser_press" || (s.name === "browser_type" && s.args.submit === true))) return ""
  const page = yield* Effect.orElseSucceed(b.page(chatId, undefined, profile), () => undefined)
  if (!page) return ""
  const submitOf = (el: Element | null) => {
    const form = el && "form" in el ? (el as HTMLInputElement).form : el?.closest("form")
    const button = form?.querySelector("button[type=submit], input[type=submit], button:not([type])")
    return button ? (button.getAttribute("aria-label") || (button as HTMLInputElement).value || button.textContent || "").trim() : ""
  }
  // Self-contained (it runs in the page): the focused element's name and its form's submit button.
  const focused = () => {
    const el = document.activeElement
    const form = el?.closest("form")
    const button = form?.querySelector("button[type=submit], input[type=submit], button:not([type])")
    const own = el?.getAttribute("aria-label") || el?.textContent || ""
    return `${own} ${button ? button.getAttribute("aria-label") || (button as HTMLInputElement).value || button.textContent || "" : ""}`.trim()
  }
  const commits = ({ name, args }: { name: BrowserToolName; args: Record<string, unknown> }) => {
    if (name === "browser_click") return quiet(() => page.getByRef(str(args.ref)).evaluate(nameOf))
    if (name === "browser_type" && args.submit === true) return quiet(() => page.getByRef(str(args.ref)).evaluate(submitOf))
    if (name === "browser_press" && /^(Enter|Space| )$/i.test(str(args.key))) return quiet(() => page.evaluate(focused))
    return Effect.succeed("")
  }
  return (yield* Effect.forEach(steps, commits, { concurrency: "unbounded" })).map((n) => n ?? "").join(" ").trim()
})

// Points the agent's cursor at an element (scrolled into view first, as the action itself would) and, when a panel
// watches, waits a moment so the cursor is seen arriving before the page changes.
const aim = Effect.fnUntraced(function* (b: Browsers, chatId: string, page: Page, ref: string, tool: BrowserToolName) {
  const target = page.getByRef(ref)
  yield* quiet(() => target.scrollIntoViewIfNeeded({ timeout: ACTION_MS }))
  const [box, name] = yield* Effect.all([quiet(() => target.boundingBox({ timeout: ACTION_MS })), quiet(() => target.evaluate(nameOf))], { concurrency: 2 })
  const size = page.viewportSize() ?? VIEWPORT
  const fraction = (v: number, of: number) => Math.min(1, Math.max(0, v / of))
  b.act(chatId, { tool, target: name || undefined, ...(box && { x: fraction(box.x + box.width / 2, size.width), y: fraction(box.y + box.height / 2, size.height) }) })
  if (box && b.watched(chatId)) yield* Effect.sleep(AIM_MS)
  return { target, name: name ? ` "${name.replaceAll('"', "'")}"` : "" }
})

const HIDDEN = "[hidden]"
const FIELD_LINE = /^(\s*)- '?(?:textbox|searchbox|spinbutton|combobox)\b.*?\[ref=([^\]]+)\][^:]*/
// Runs in the page, where FOCUS_SCRIPT left isSecretField.
const secretValues = (els: Element[]) => els.filter((el) => (window as unknown as { __zorelSecret?: typeof isSecretField }).__zorelSecret?.(el)).map((el) => (el as HTMLInputElement).value)
const SECRET_MIN = 6 // shorter values would hide common text elsewhere on the page

/**
 * The page as the agent reads it, without what is in its password and card fields: the model never needs the value, and
 * a person may have typed it. A field that can't be checked (the page moved on) is hidden too.
 */
const readPage = Effect.fnUntraced(function* (page: Page) {
  const lines = (yield* use(() => page.ariaSnapshot({ mode: "ai" }))).split("\n")
  const indent = (line: string) => line.length - line.trimStart().length
  const hidden = yield* Effect.forEach(
    lines,
    (line) => {
      const ref = FIELD_LINE.exec(line)?.[2]
      return ref ? Effect.orElseSucceed(use(() => page.getByRef(ref).evaluate(isSecretField, undefined, { timeout: 1000 })), () => true) : Effect.succeed(false)
    },
    { concurrency: "unbounded" }
  )
  const out: string[] = []
  let under = -1 // the indent of the secret field whose own lines (placeholder, value) are being dropped
  for (const [i, line] of lines.entries()) {
    if (under >= 0 && indent(line) > under) continue
    under = hidden[i] ? indent(line) : -1
    out.push(hidden[i] ? `${FIELD_LINE.exec(line)![0]}: ${HIDDEN}` : line)
  }
  // The same value shown elsewhere on the page (a preview of what was typed).
  const values = yield* Effect.forEach(page.frames(), (frame) => quiet(() => frame.locator("input").evaluateAll(secretValues)), { concurrency: "unbounded" })
  return values.flatMap((v) => v ?? []).reduce((text, value) => (value.length < SECRET_MIN ? text : text.replaceAll(value, HIDDEN)), out.join("\n"))
})

/** A saved login to type (spec 048). The refs are from the agent; everything else from the vault. */
export interface Login {
  readonly origin: string
  readonly username: string
  readonly password: string
  readonly passwordRef: string
  readonly usernameRef: string // "": the username is already there
  readonly submit: boolean
}

const isPassword = (el: Node) => el instanceof HTMLInputElement && el.type === "password"
const isUsername = (el: Node) => el instanceof HTMLInputElement && ["text", "email", "tel"].includes(el.type)

/**
 * Types a saved login into the page. The password goes only into a password field of a frame that is at the login's
 * exact origin. The field is held from the check to the typing: if the frame goes elsewhere meanwhile, its element is
 * gone and nothing is typed. A PageFailed here may quote the password: the caller never shows it.
 */
export const fillLogin = Effect.fn("browser.fillLogin")(function* (b: Browsers, chatId: string, login: Login, profile: string, agentId: string) {
  yield* b.guard(chatId)
  b.setActor(chatId, agentId)
  const type = Effect.gen(function* () {
    const page = yield* b.page(chatId, undefined, profile)
    const hold = Effect.fnUntraced(function* (ref: string, fits: (el: Node) => boolean, what: string) {
      const { target } = yield* aim(b, chatId, page, ref, "browser_type")
      const field = yield* quiet(() => target.elementHandle({ timeout: ACTION_MS }))
      if (!field || !(yield* use(() => field.evaluate(fits)))) return yield* new BrowserError({ message: `${ref} isn't a ${what} field. Read the page again.` })
      const frame = yield* use(() => field.ownerFrame())
      const at = frame ? (URL.parse(frame.url())?.origin ?? "another page") : "another page"
      if (at !== login.origin) return yield* new BrowserError({ message: `This login is for ${login.origin} and the field is at ${at}: nothing was typed. If that is the right sign-in page, ask the user to save a login for it.` })
      return { field, frame }
    })
    const password = yield* hold(login.passwordRef, isPassword, "password")
    const username = login.usernameRef ? yield* hold(login.usernameRef, isUsername, "username") : undefined
    if (username && username.frame !== password.frame) return yield* new BrowserError({ message: "The two fields are in different parts of the page: nothing was typed." })
    yield* b.guard(chatId) // the person may have taken over meanwhile
    if (username) yield* use(() => username.field.fill(login.username, { timeout: ACTION_MS }))
    yield* use(() => password.field.fill(login.password, { timeout: ACTION_MS }))
    if (!login.submit) return "Typed."
    yield* use(() => password.field.press("Enter", { timeout: ACTION_MS }))
    yield* quiet(() => page.waitForLoadState("domcontentloaded", { timeout: ACTION_MS }))
    return `Typed and submitted. Now: ${yield* pageLine(page)}`
  })
  return yield* Effect.ensuring(type, Effect.andThen(Effect.sync(() => b.act(chatId, { tool: "browser_type", done: true })), b.keep(profile)))
})

const browserStep = (b: Browsers, chatId: string, name: BrowserToolName, args: Record<string, unknown>, root?: string, profile?: string): Effect.Effect<string, BrowserError | PageFailed> =>
  Effect.suspend(() => {
    b.act(chatId, { tool: name, target: ABOUT[name]?.(args) })
    return STEPS[name]({ b, chatId, name, args, root, profile, page: b.page(chatId, undefined, profile) })
  })

interface Step {
  readonly b: Browsers
  readonly chatId: string
  readonly name: BrowserToolName
  readonly args: Record<string, unknown>
  readonly root: string | undefined
  readonly profile: string | undefined
  readonly page: Effect.Effect<Page, BrowserError | PageFailed> // the agent's tab, opened when it has none
}
type Do = (s: Step) => Effect.Effect<string, BrowserError | PageFailed>
const aimed = (s: Step) => Effect.flatMap(s.page, (page) => Effect.map(aim(s.b, s.chatId, page, str(s.args.ref), s.name), (aimedAt) => ({ page, ...aimedAt })))

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i
// What each tool does on the page.
const STEPS: Record<BrowserToolName, Do> = {
  browser_navigate: Effect.fnUntraced(function* (s) {
    const url = yield* webUrl(str(s.args.url))
    const page = yield* s.page
    yield* use(() => page.goto(url, { timeout: NAV_MS, waitUntil: "domcontentloaded" })).pipe(
      Effect.mapError((e) => (s.b.fenced && LOCAL.test(url) ? new BrowserError({ message: "On this server the browser opens a local site only when zorel_preview started it, in this chat or in a task of the same work. Start it with zorel_preview." }) : e))
    )
    return `Opened ${yield* pageLine(page)}`
  }),
  browser_snapshot: Effect.fnUntraced(function* (s) {
    const page = yield* s.page
    const snap = yield* readPage(page)
    return `Page: ${yield* pageLine(page)}\n${snap}` // a long page is shortened for the agent like any large result (tools.ts compact)
  }),
  browser_click: Effect.fnUntraced(function* (s) {
    const { page, target, name } = yield* aimed(s)
    yield* use(() => target.click({ timeout: ACTION_MS }))
    yield* quiet(() => page.waitForLoadState("domcontentloaded", { timeout: ACTION_MS }))
    return `Clicked${name}. Now: ${yield* pageLine(page)}`
  }),
  browser_type: Effect.fnUntraced(function* (s) {
    const { page, target, name } = yield* aimed(s)
    yield* use(() => target.fill(str(s.args.text), { timeout: ACTION_MS }))
    if (s.args.submit !== true) return `Typed${name && ` in${name}`}.`
    yield* use(() => target.press("Enter", { timeout: ACTION_MS }))
    return `Typed${name && ` in${name}`} and submitted. Now: ${yield* pageLine(page)}`
  }),
  browser_press: Effect.fnUntraced(function* (s) {
    const page = yield* s.page
    yield* use(() => page.keyboard.press(str(s.args.key)))
    return `Pressed ${str(s.args.key)}. Now: ${yield* pageLine(page)}`
  }),
  browser_wait: Effect.fnUntraced(function* (s) {
    const page = yield* s.page
    const text = str(s.args.text)
    if (text) {
      yield* use(() => page.getByText(text).first().waitFor({ state: "visible", timeout: ACTION_MS }))
      return `"${text}" is on the page.`
    }
    const seconds = Math.min(10, Math.max(0, Number(s.args.seconds) || 1))
    yield* Effect.sleep(seconds * 1000)
    return `Waited ${seconds} s.`
  }),
  browser_tabs: Effect.fnUntraced(function* ({ b, chatId, args, profile }) {
    const action = str(args.action) || "list"
    const id = str(args.id)
    if (action === "new") yield* b.newTab(chatId, str(args.url) || undefined, profile)
    if (action === "select" || action === "close") {
      if (profile) yield* b.ownTab(chatId, id, profile)
      yield* action === "select" ? b.select(chatId, id) : b.closeTab(chatId, id)
    }
    const tabs = yield* b.tabs(chatId)
    return tabs.length ? tabs.map((t) => `${t.active ? "*" : " "} ${t.id}  ${t.title || "(untitled)"} — ${t.url}`).join("\n") : "No tabs."
  }),
  browser_back: Effect.fnUntraced(function* (s) {
    const page = yield* s.page
    yield* use(() => page.goBack({ timeout: NAV_MS, waitUntil: "domcontentloaded" }))
    return `Back. Now: ${yield* pageLine(page)}`
  }),
  browser_hover: Effect.fnUntraced(function* (s) {
    const { target, name } = yield* aimed(s)
    yield* use(() => target.hover({ timeout: ACTION_MS }))
    return `Hovered${name}.`
  }),
  browser_select: Effect.fnUntraced(function* (s) {
    const values = Array.isArray(s.args.values) ? s.args.values.map(String) : [str(s.args.values)]
    const { target } = yield* aimed(s)
    const chosen = yield* use(() => target.selectOption(values, { timeout: ACTION_MS }))
    return `Selected ${chosen.join(", ") || "nothing"}.`
  }),
  browser_scroll: Effect.fnUntraced(function* (s) {
    const page = yield* s.page
    yield* use(() => page.mouse.wheel(0, Number(s.args.dy) || 0))
    return "Scrolled."
  }),
  browser_upload: Effect.fnUntraced(function* (s) {
    const { root } = s
    if (!root) return yield* new BrowserError({ message: "Uploads need a chat folder." })
    // Real paths: a link inside the folder can't point the upload at a file outside it.
    const real = (p: string) => (existsSync(p) ? realpathSync(p) : p)
    const base = real(root)
    const paths = (Array.isArray(s.args.paths) ? s.args.paths : []).map((p) => real(resolve(root, String(p))))
    const outside = paths.find((p) => !(p === base || p.startsWith(base + sep)) || !existsSync(p))
    if (!paths.length || outside) return yield* new BrowserError({ message: `Only existing files inside the chat's folder${outside ? ` (not ${outside})` : ""}.` })
    const { page, target } = yield* aimed(s)
    // A file input takes the files directly; a button that opens a picker gets them through the chooser.
    const pick = Effect.flatMap(
      Effect.all([use(() => page.waitForEvent("filechooser", { timeout: ACTION_MS })), use(() => target.click({ timeout: ACTION_MS }))], { concurrency: 2 }),
      ([chooser]) => use(() => chooser.setFiles(paths))
    )
    yield* Effect.catch(use(() => target.setInputFiles(paths, { timeout: ACTION_MS })), () => pick)
    return `Attached ${paths.length} file${paths.length > 1 ? "s" : ""}.`
  }),
  browser_dialog: ({ b, chatId, args }) =>
    Effect.sync(() => {
      b.setNextDialog(chatId, args.accept === true, typeof args.text === "string" ? args.text : undefined)
      return args.accept === true ? "The next dialog will be accepted." : "The next dialog will be dismissed."
    }),
  browser_run: Effect.fnUntraced(function* ({ b, chatId, args, root, profile }) {
    const steps = (Array.isArray(args.steps) ? args.steps : []).slice(0, 20)
    const did: string[] = []
    for (const [i, raw] of steps.entries()) {
      yield* b.guard(chatId) // the person may take over between two steps
      const step = stepOf((raw ?? {}) as Record<string, unknown>)
      if (!step || step.name === "browser_run") return yield* new BrowserError({ message: `Step ${i + 1} is not one of navigate, click, type, press, hover, select, scroll, wait.` })
      const said = yield* Effect.mapError(browserStep(b, chatId, step.name, step.args, root, profile), (e) => new BrowserError({ message: `Step ${i + 1} (${step.name.replace("browser_", "")}) failed: ${e.message}` }))
      did.push(`${i + 1}. ${said.replace(/ Now: .*$/s, "")}`) // the page it is on now comes once, at the end
    }
    return `${did.join("\n")}\n${yield* browserStep(b, chatId, "browser_snapshot", {}, root, profile)}`
  })
}
