// The agents' browser tools: what each tool does on the chat's browser (browser.ts), the list the model sees, and the
// steps that show it in the chat. The service itself (pages, control, what the panels see) stays in browser.ts.
import { existsSync, realpathSync } from "node:fs"
import { resolve, sep } from "node:path"
import type { Page } from "playwright-core"
import { ACTION_MS, AIM_MS, type Browsers, BrowserError, isSecretField, NAV_MS, profileOf, VIEWPORT, webUrl } from "./browser.ts"
import { str } from "./tools.ts"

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

const pageLine = async (page: Page) => `${(await page.title().catch(() => "")) || "(untitled)"} — ${page.url()}`

// One tool call on the chat's browser; the text the model gets back (with any dialog the page opened meanwhile).
// root: the chat's folder (uploads come only from inside it). profile: whose context a tab the agent opens uses.
export async function runBrowserTool(b: Browsers, chatId: string, name: BrowserToolName, args: Record<string, unknown>, root?: string, profile?: string, agentId: string | null = null): Promise<string> {
  b.guard(chatId)
  b.setActor(chatId, agentId)
  const text = await browserStep(b, chatId, name, args, root, profile).finally(() => b.act(chatId, { tool: name, done: true }))
  if (BROWSER_TOOLS.find((t) => t.name === name)?.writes) void b.save(b.activeProfile(chatId) ?? profileOf(undefined)) // a sign-in it just did stays
  const dialogs = b.takeDialogs(chatId)
  return dialogs.length ? `${text}\nDialogs: ${dialogs.join("; ")}` : text
}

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
  (el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("title") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 80)

// The real names of what an action would commit to, read from the page (never the agent's own label): the element
// a click lands on, the submit button of the form a typed Enter or a pressed Enter would send. browserRoute tests
// them against RISKY, for browser_run's steps too.
export async function actionNames(b: Browsers, chatId: string, name: BrowserToolName, args: Record<string, unknown>, profile?: string): Promise<string> {
  const steps = name === "browser_run" ? (Array.isArray(args.steps) ? args.steps : []).slice(0, 20).flatMap((raw) => stepOf((raw ?? {}) as Record<string, unknown>) ?? []) : [{ name, args }]
  if (!steps.some((s) => s.name === "browser_click" || s.name === "browser_press" || (s.name === "browser_type" && s.args.submit === true))) return ""
  const page = await b.page(chatId, undefined, profile).catch(() => undefined)
  if (!page) return ""
  const submitOf = (el: Element | null) => {
    const form = el && "form" in el ? (el as HTMLInputElement).form : el?.closest("form")
    const button = form?.querySelector("button[type=submit], input[type=submit], button:not([type])")
    return button ? (button.getAttribute("aria-label") || (button as HTMLInputElement).value || button.textContent || "").trim() : ""
  }
  const names = await Promise.all(
    steps.map(async (s) => {
      if (s.name === "browser_click") return page.getByRef(str(s.args.ref)).evaluate(nameOf).catch(() => "")
      if (s.name === "browser_type" && s.args.submit === true) return page.getByRef(str(s.args.ref)).evaluate(submitOf).catch(() => "")
      if (s.name === "browser_press" && /^(Enter|Space| )$/i.test(str(s.args.key)))
        return page.evaluate(() => {
          // Self-contained (it runs in the page): the focused element's name and its form's submit button.
          const el = document.activeElement
          const form = el?.closest("form")
          const button = form?.querySelector("button[type=submit], input[type=submit], button:not([type])")
          const own = el?.getAttribute("aria-label") || el?.textContent || ""
          return `${own} ${button ? button.getAttribute("aria-label") || (button as HTMLInputElement).value || button.textContent || "" : ""}`.trim()
        }).catch(() => "")
      return ""
    })
  )
  return names.join(" ").trim()
}

// Points the agent's cursor at an element (scrolled into view first, as the action itself would) and, when a panel
// watches, waits a moment so the cursor is seen arriving before the page changes.
async function aim(b: Browsers, chatId: string, page: Page, ref: string, tool: BrowserToolName) {
  const target = page.getByRef(ref)
  await target.scrollIntoViewIfNeeded({ timeout: ACTION_MS }).catch(() => undefined)
  const [box, name] = await Promise.all([target.boundingBox({ timeout: ACTION_MS }).catch(() => null), target.evaluate(nameOf).catch(() => "")])
  const size = page.viewportSize() ?? VIEWPORT
  const fraction = (v: number, of: number) => Math.min(1, Math.max(0, v / of))
  b.act(chatId, { tool, target: name || undefined, ...(box && { x: fraction(box.x + box.width / 2, size.width), y: fraction(box.y + box.height / 2, size.height) }) })
  if (box && b.watched(chatId)) await page.waitForTimeout(AIM_MS)
  return target
}

const HIDDEN = "[hidden]"
const FIELD_LINE = /^(\s*)- '?(?:textbox|searchbox|spinbutton|combobox)\b.*?\[ref=([^\]]+)\][^:]*/
// Runs in the page, where FOCUS_SCRIPT left isSecretField.
const secretValues = (els: Element[]) => els.filter((el) => (window as unknown as { __zorelSecret?: typeof isSecretField }).__zorelSecret?.(el)).map((el) => (el as HTMLInputElement).value)
const SECRET_MIN = 6 // shorter values would hide common text elsewhere on the page

/**
 * The page as the agent reads it, without what is in its password and card fields: the model never needs the value, and
 * a person may have typed it. A field that can't be checked (the page moved on) is hidden too.
 */
async function readPage(page: Page): Promise<string> {
  const lines = (await page.ariaSnapshot({ mode: "ai" })).split("\n")
  const indent = (line: string) => line.length - line.trimStart().length
  const hidden = await Promise.all(
    lines.map((line) => {
      const ref = FIELD_LINE.exec(line)?.[2]
      return ref ? page.getByRef(ref).evaluate(isSecretField, undefined, { timeout: 1000 }).catch(() => true) : false
    })
  )
  const out: string[] = []
  let under = -1 // the indent of the secret field whose own lines (placeholder, value) are being dropped
  for (const [i, line] of lines.entries()) {
    if (under >= 0 && indent(line) > under) continue
    under = hidden[i] ? indent(line) : -1
    out.push(hidden[i] ? `${FIELD_LINE.exec(line)![0]}: ${HIDDEN}` : line)
  }
  // The same value shown elsewhere on the page (a preview of what was typed).
  const values = await Promise.all(page.frames().map((frame) => frame.locator("input").evaluateAll(secretValues).catch(() => [])))
  return values.flat().reduce((text, value) => (value.length < SECRET_MIN ? text : text.replaceAll(value, HIDDEN)), out.join("\n"))
}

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
 * gone and nothing is typed. What it throws besides BrowserError may quote the password: the caller never shows it.
 */
export async function fillLogin(b: Browsers, chatId: string, login: Login, profile: string, agentId: string): Promise<string> {
  b.guard(chatId)
  b.setActor(chatId, agentId)
  try {
    const page = await b.page(chatId, undefined, profile)
    const hold = async (ref: string, fits: (el: Node) => boolean, what: string) => {
      const field = await (await aim(b, chatId, page, ref, "browser_type")).elementHandle({ timeout: ACTION_MS }).catch(() => null)
      if (!field || !(await field.evaluate(fits))) throw new BrowserError(`${ref} isn't a ${what} field. Read the page again.`)
      const frame = await field.ownerFrame()
      const at = frame ? (URL.parse(frame.url())?.origin ?? "another page") : "another page"
      if (at !== login.origin) throw new BrowserError(`This login is for ${login.origin} and the field is at ${at}: nothing was typed. If that is the right sign-in page, ask the user to save a login for it.`)
      return { field, frame }
    }
    const password = await hold(login.passwordRef, isPassword, "password")
    const username = login.usernameRef ? await hold(login.usernameRef, isUsername, "username") : undefined
    if (username && username.frame !== password.frame) throw new BrowserError("The two fields are in different parts of the page: nothing was typed.")
    b.guard(chatId) // the person may have taken over meanwhile
    await username?.field.fill(login.username, { timeout: ACTION_MS })
    await password.field.fill(login.password, { timeout: ACTION_MS })
    if (!login.submit) return "Typed."
    await password.field.press("Enter", { timeout: ACTION_MS })
    await page.waitForLoadState("domcontentloaded", { timeout: ACTION_MS }).catch(() => undefined)
    return `Typed and submitted. Now: ${await pageLine(page)}`
  } finally {
    b.act(chatId, { tool: "browser_type", done: true })
    void b.save(profile)
  }
}

async function browserStep(b: Browsers, chatId: string, name: BrowserToolName, args: Record<string, unknown>, root?: string, profile?: string): Promise<string> {
  const page_ = () => b.page(chatId, undefined, profile)
  b.act(chatId, { tool: name, target: ABOUT[name]?.(args) })
  switch (name) {
    case "browser_navigate": {
      const page = await page_()
      const url = webUrl(str(args.url))
      await page.goto(url, { timeout: NAV_MS, waitUntil: "domcontentloaded" })
      return `Opened ${await pageLine(page)}`
    }
    case "browser_snapshot": {
      const page = await page_()
      const snap = await readPage(page)
      const head = `Page: ${await pageLine(page)}\n`
      return head + snap // a long page is shortened for the agent like any large result (tools.ts compact)
    }
    case "browser_click": {
      const page = await page_()
      await (await aim(b, chatId, page, str(args.ref), name)).click({ timeout: ACTION_MS })
      await page.waitForLoadState("domcontentloaded", { timeout: ACTION_MS }).catch(() => undefined)
      return `Clicked. Now: ${await pageLine(page)}`
    }
    case "browser_type": {
      const page = await page_()
      const field = await aim(b, chatId, page, str(args.ref), name)
      await field.fill(str(args.text), { timeout: ACTION_MS })
      if (args.submit === true) await field.press("Enter", { timeout: ACTION_MS })
      return args.submit === true ? `Typed and submitted. Now: ${await pageLine(page)}` : "Typed."
    }
    case "browser_press": {
      const page = await page_()
      await page.keyboard.press(str(args.key))
      return `Pressed ${str(args.key)}. Now: ${await pageLine(page)}`
    }
    case "browser_wait": {
      const page = await page_()
      if (str(args.text)) {
        await page.getByText(str(args.text)).first().waitFor({ state: "visible", timeout: ACTION_MS })
        return `"${str(args.text)}" is on the page.`
      }
      const s = Math.min(10, Math.max(0, Number(args.seconds) || 1))
      await page.waitForTimeout(s * 1000)
      return `Waited ${s} s.`
    }
    case "browser_tabs": {
      const action = str(args.action) || "list"
      if (action === "new") await b.newTab(chatId, str(args.url) || undefined, profile)
      else if (action === "select" || action === "close") {
        if (profile) b.ownTab(chatId, str(args.id), profile)
        await (action === "select" ? b.select(chatId, str(args.id)) : b.closeTab(chatId, str(args.id)))
      }
      const tabs = await b.tabs(chatId)
      return tabs.length ? tabs.map((t) => `${t.active ? "*" : " "} ${t.id}  ${t.title || "(untitled)"} — ${t.url}`).join("\n") : "No tabs."
    }
    case "browser_back": {
      const page = await page_()
      await page.goBack({ timeout: NAV_MS, waitUntil: "domcontentloaded" })
      return `Back. Now: ${await pageLine(page)}`
    }
    case "browser_hover": {
      const page = await page_()
      await (await aim(b, chatId, page, str(args.ref), name)).hover({ timeout: ACTION_MS })
      return "Hovered."
    }
    case "browser_select": {
      const page = await page_()
      const values = Array.isArray(args.values) ? args.values.map(String) : [str(args.values)]
      const chosen = await (await aim(b, chatId, page, str(args.ref), name)).selectOption(values, { timeout: ACTION_MS })
      return `Selected ${chosen.join(", ") || "nothing"}.`
    }
    case "browser_scroll": {
      const page = await page_()
      await page.mouse.wheel(0, Number(args.dy) || 0)
      return "Scrolled."
    }
    case "browser_upload": {
      if (!root) throw new BrowserError("Uploads need a chat folder.")
      // Real paths: a link inside the folder can't point the upload at a file outside it.
      const real = (p: string) => (existsSync(p) ? realpathSync(p) : p)
      const base = real(root)
      const paths = (Array.isArray(args.paths) ? args.paths : []).map((p) => real(resolve(root, String(p))))
      const outside = paths.find((p) => !(p === base || p.startsWith(base + sep)) || !existsSync(p))
      if (!paths.length || outside) throw new BrowserError(`Only existing files inside the chat's folder${outside ? ` (not ${outside})` : ""}.`)
      const page = await page_()
      const target = await aim(b, chatId, page, str(args.ref), name)
      // A file input takes the files directly; a button that opens a picker gets them through the chooser.
      await target.setInputFiles(paths, { timeout: ACTION_MS }).catch(async () => {
        const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: ACTION_MS }), target.click({ timeout: ACTION_MS })])
        await chooser.setFiles(paths)
      })
      return `Attached ${paths.length} file${paths.length > 1 ? "s" : ""}.`
    }
    case "browser_dialog": {
      b.setNextDialog(chatId, args.accept === true, typeof args.text === "string" ? args.text : undefined)
      return args.accept === true ? "The next dialog will be accepted." : "The next dialog will be dismissed."
    }
    case "browser_run": {
      const steps = (Array.isArray(args.steps) ? args.steps : []).slice(0, 20)
      for (const [i, raw] of steps.entries()) {
        b.guard(chatId) // the person may take over between two steps
        const step = stepOf((raw ?? {}) as Record<string, unknown>)
        if (!step || step.name === "browser_run") throw new BrowserError(`Step ${i + 1} is not one of navigate, click, type, press, hover, select, scroll, wait.`)
        try {
          await browserStep(b, chatId, step.name, step.args, root, profile)
        } catch (e) {
          throw new BrowserError(`Step ${i + 1} (${step.name.replace("browser_", "")}) failed: ${e instanceof Error ? e.message.split("\n")[0] : e}`)
        }
      }
      return `Did ${steps.length} step${steps.length === 1 ? "" : "s"}.\n${await browserStep(b, chatId, "browser_snapshot", {}, root, profile)}`
    }
  }
}
