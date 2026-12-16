import { afterAll, expect, test } from "bun:test"
import { randomBytes } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type BrowserAct, Browsers, parsePanelFrame, seal, unseal, webUrl } from "./browser.ts"
import { actionNames, fillLogin, runBrowserTool, stepOf } from "./browser-tools.ts"

const KEY = randomBytes(32)

test("agents open web addresses only, in a new tab too (file: would read this computer)", async () => {
  expect(webUrl("example.com")).toBe("https://example.com")
  expect(webUrl("http://127.0.0.1:3000/")).toBe("http://127.0.0.1:3000/")
  for (const u of ["file:///etc/hosts", "chrome://settings", "view-source:https://a.b", "javascript:alert(1)"]) expect(() => webUrl(u)).toThrow("Only http and https")
  // Refused before the browser even starts.
  await expect(new Browsers(join(tmpdir(), "zorel-unused"), KEY).newTab("c", "file:///etc/hosts")).rejects.toThrow("Only http and https")
})

test("saved logins are sealed: the file shows nothing and opens only with its key", () => {
  const state = { cookies: [{ name: "sid", value: "SECRET-COOKIE", domain: "a.b", path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax" as const }], origins: [] }
  const bytes = seal(KEY, state)
  expect(bytes.toString("utf8")).not.toContain("SECRET-COOKIE")
  expect(unseal(KEY, bytes)).toEqual(state)
  expect(() => unseal(randomBytes(32), bytes)).toThrow()
})

test("parsePanelFrame: positions as fractions, bounded text, known kinds only", () => {
  expect(parsePanelFrame(`{"t":"click","x":0.5,"y":0.25}`)).toEqual({ t: "click", x: 0.5, y: 0.25, button: "left", clicks: 1 })
  expect(parsePanelFrame(`{"t":"click","x":1.5,"y":0.2}`)).toBeUndefined() // off the frame
  expect(parsePanelFrame(`{"t":"wheel","x":0.1,"y":0.1,"dx":0,"dy":99999}`)).toMatchObject({ dy: 5000 }) // clamped
  expect(parsePanelFrame(`{"t":"key","key":"Enter"}`)).toEqual({ t: "key", key: "Enter" })
  expect(parsePanelFrame(`{"t":"nav","url":"example.com"}`)).toEqual({ t: "nav", url: "example.com" })
  expect(parsePanelFrame(`{"t":"release"}`)).toEqual({ t: "release" })
  expect(parsePanelFrame(`{"t":"take"}`)).toEqual({ t: "take" }) // Assumir: control without touching the page
  expect(parsePanelFrame(`{"t":"viewport","size":"phone"}`)).toEqual({ t: "viewport", size: "phone" }) // the person's view
  expect(parsePanelFrame(`{"t":"viewport","size":"tablet"}`)).toBeUndefined() // only the two sizes
  expect(parsePanelFrame(`{"t":"view","id":"t1"}`)).toEqual({ t: "view", id: "t1" }) // looking, not driving
  expect(parsePanelFrame(`{"t":"previews"}`)).toEqual({ t: "previews" })
  expect(parsePanelFrame(`{"t":"newtab","owner":"a1b2-c3"}`)).toEqual({ t: "newtab", owner: "a1b2-c3" }) // into that agent's browser
  expect(parsePanelFrame(`{"t":"newtab","owner":"../etc"}`)).toEqual({ t: "newtab", owner: undefined }) // not a profile: the person's own
  expect(parsePanelFrame(`{"t":"eval","js":"1"}`)).toBeUndefined()
  expect(parsePanelFrame("nope")).toBeUndefined()
})

test("stepOf: browser_run steps to tools; anything else is refused", () => {
  expect(stepOf({ click: "e3" })).toEqual({ name: "browser_click", args: { ref: "e3" } })
  expect(stepOf({ type: "e1", text: "hi", submit: true })).toEqual({ name: "browser_type", args: { ref: "e1", text: "hi", submit: true } })
  expect(stepOf({ wait: 2 })).toEqual({ name: "browser_wait", args: { seconds: 2 } })
  expect(stepOf({ eval: "1" })).toBeUndefined()
})

// A real Chrome, or the Chromium in PLAYWRIGHT_BROWSERS_PATH (skipped when the machine has none): read, type and click by ref, and the person's hold.
const chrome = existsSync("/Applications/Google Chrome.app") || !!process.env.PLAYWRIGHT_BROWSERS_PATH
const site = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: (req) =>
    new URL(req.url).pathname === "/secrets"
      ? new Response(
          `<title>Sign in</title><label>User <input value="ana"></label><label>Password <input id="p" type="password"></label><label>Again <input type="password" placeholder="Repeat: it"></label>
          <label>Card <input autocomplete="cc-number" value="4111111111111111"></label><label>Note <input placeholder="Any" value="plain note"></label>
          <button onclick="p.type='text'">Show</button><p id="echo"></p><script>p.oninput = () => (echo.textContent = "typed " + p.value)</script>
          <iframe srcdoc="<label>Inner <input type=password value=frame-secret></label>"></iframe>`,
          { headers: { "content-type": "text/html" } }
        )
      : new URL(req.url).pathname === "/login"
      ? new Response("<title>In</title>signed in", { headers: { "content-type": "text/html", "set-cookie": "sid=agent-a; Path=/; Max-Age=3600" } })
      : new Response(`<title>Shop</title><h1>Shop</h1><label>Email <input></label><button onclick="document.querySelector('h1').textContent='ok '+document.querySelector('input').value">Buy</button><button onclick="document.querySelector('h1').textContent=confirm('Sure?')?'yes':'no'">Ask</button><input type="password" id="pw">`, {
      headers: { "content-type": "text/html" }
    })
})
const b = new Browsers(mkdtempSync(join(tmpdir(), "zorel-browser-")), KEY)
afterAll(async () => {
  await b.close()
  site.stop(true)
})

test.skipIf(!chrome)(
  "browser tools: navigate, snapshot with refs, type and click by ref; a person's hold refuses the agent",
  async () => {
    expect(await runBrowserTool(b, "chat-1", "browser_navigate", { url: `http://127.0.0.1:${site.port}/` })).toContain("Shop")
    const snap = await runBrowserTool(b, "chat-1", "browser_snapshot", {})
    const input = /textbox "Email" \[ref=(e\d+)\]/.exec(snap)?.[1]
    const button = /button "Buy" \[ref=(e\d+)\]/.exec(snap)?.[1]
    expect(input && button).toBeTruthy()
    await runBrowserTool(b, "chat-1", "browser_type", { ref: input, text: "a@b.c" })
    await runBrowserTool(b, "chat-1", "browser_click", { ref: button })
    expect(await runBrowserTool(b, "chat-1", "browser_snapshot", {})).toContain('heading "ok a@b.c"')
    expect((await b.tabs("chat-2")).length).toBe(0) // another chat has its own tabs

    // One call, several steps; a confirm is dismissed by default and reported, or accepted when asked.
    const ask = /button "Ask" \[ref=(e\d+)\]/.exec(await runBrowserTool(b, "chat-1", "browser_snapshot", {}))?.[1]
    const run = await runBrowserTool(b, "chat-1", "browser_run", { steps: [{ click: ask }] })
    expect(run).toContain('heading "no"')
    expect(run).toContain('Dialogs: confirm "Sure?" → dismissed')
    await runBrowserTool(b, "chat-1", "browser_dialog", { accept: true })
    expect(await runBrowserTool(b, "chat-1", "browser_run", { steps: [{ click: ask }] })).toContain('heading "yes"')

    b.setControl("chat-1", true)
    await expect(runBrowserTool(b, "chat-1", "browser_snapshot", {})).rejects.toThrow(/has control of the browser/)
    b.setControl("chat-1", false)
    expect(await runBrowserTool(b, "chat-1", "browser_snapshot", {})).toContain("Shop")
  },
  30_000
)

test.skipIf(!chrome)(
  "what is in a password or card field never reaches the agent: shown as text, with a placeholder, in a frame or repeated on the page",
  async () => {
    await runBrowserTool(b, "chat-s", "browser_navigate", { url: `http://127.0.0.1:${site.port}/secrets` })
    const page = await b.page("chat-s")
    await page.locator("#p").fill("first-secret")
    await page.getByLabel("Again").fill("second-secret")
    await page.getByText("Show").click()
    const snap = await runBrowserTool(b, "chat-s", "browser_snapshot", {})
    for (const secret of ["first-secret", "second-secret", "frame-secret", "4111111111111111"]) expect(snap).not.toContain(secret)
    expect(snap.match(/: \[hidden\]/g)?.length).toBe(4)
    expect(snap).toContain("typed [hidden]")
    for (const kept of ["ana", "plain note", 'textbox "Password"', 'button "Show"']) expect(snap).toContain(kept)
    expect(/textbox "Password"[^\n]*\[ref=e\d+\]/.test(snap)).toBe(true) // still a field the agent can act on
  },
  30_000
)

test.skipIf(!chrome)(
  "closing the only tab: the panels end with no tabs, even when an older notice was still being read",
  async () => {
    for (let i = 0; i < 5; i++) {
      const seen: number[] = []
      const detach = await b.attach("chat-c", { person: "ana", state: (s) => seen.push(s.tabs.length), frame: () => {}, act: () => {} })
      const id = await b.newTab("chat-c", `http://127.0.0.1:${site.port}/`)
      // What the panel's X does: the person takes control (a notice starts) and the tab closes under it.
      const closing = b.closeTab("chat-c", id)
      b.setControl("chat-c", true, { person: "ana" })
      await closing
      await Bun.sleep(300)
      expect(seen.at(-1)).toBe(0)
      detach()
    }
  },
  60_000
)

test.skipIf(!chrome)(
  "each agent browses in its own context; its logins survive a restart, sealed on disk",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "zorel-browser-state-"))
    const one = new Browsers(dir, KEY)
    const site_ = `http://127.0.0.1:${site.port}`
    await runBrowserTool(one, "c", "browser_navigate", { url: `${site_}/login` }, undefined, "agent-a")
    const cookie = async (br: Browsers, chat: string, profile: string) => {
      await runBrowserTool(br, chat, "browser_navigate", { url: `${site_}/` }, undefined, profile)
      return (await (await br.page(chat)).context().cookies()).find((c) => c.name === "sid")?.value
    }
    expect(await cookie(one, "c", "agent-a")).toBe("agent-a")
    expect(await cookie(one, "other", "agent-b")).toBeUndefined() // another agent doesn't see it
    await one.close()
    expect(readFileSync(join(dir, "agent-a.bin")).toString("utf8")).not.toContain("agent-a\"")
    const two = new Browsers(dir, KEY)
    expect(await cookie(two, "c", "agent-a")).toBe("agent-a")
    await two.close()
    const wrongKey = new Browsers(dir, randomBytes(32))
    expect(await cookie(wrongKey, "c", "agent-a")).toBeUndefined() // starts empty, doesn't fail
    await wrongKey.close()
  },
  60_000
)

test.skipIf(!chrome)(
  "a watching panel sees the agent: who, the element's name, where (fractions), then done; risky names come from the page",
  async () => {
    const acts: BrowserAct[] = []
    const detach = await b.attach("chat-3", { state: () => {}, frame: () => {}, act: (a) => acts.push(a) })
    await runBrowserTool(b, "chat-3", "browser_navigate", { url: `http://127.0.0.1:${site.port}/` }, undefined, "agent-a", "agent-a")
    const buy = /button "Buy" \[ref=(e\d+)\]/.exec(await runBrowserTool(b, "chat-3", "browser_snapshot", {}, undefined, "agent-a", "agent-a"))?.[1]
    // The agent's own label says "button"; the page says Buy (RISKY), for a click and inside browser_run.
    expect(await actionNames(b, "chat-3", "browser_click", { ref: buy, element: "button" }, "agent-a")).toBe("Buy")
    expect(await actionNames(b, "chat-3", "browser_run", { steps: [{ click: buy }] }, "agent-a")).toBe("Buy")
    acts.length = 0
    await runBrowserTool(b, "chat-3", "browser_click", { ref: buy }, undefined, "agent-a", "agent-a")
    const aimed = acts.find((a) => a.x !== undefined)
    expect(aimed).toMatchObject({ agentId: "agent-a", tool: "browser_click", target: "Buy" })
    expect(aimed!.x).toBeGreaterThan(0)
    expect(aimed!.x).toBeLessThan(1)
    expect(acts.at(-1)).toMatchObject({ tool: "browser_click", done: true })
    expect(JSON.stringify(acts)).not.toContain("a@b.c") // what's typed never travels

    // Another agent in the same chat works in a tab of its own, not agent-a's.
    await runBrowserTool(b, "chat-3", "browser_snapshot", {}, undefined, "agent-b", "agent-b")
    expect(b.activeProfile("chat-3")).toBe("agent-b")
    const tabA = (await b.tabs("chat-3")).find((t) => !t.active)!.id
    await expect(runBrowserTool(b, "chat-3", "browser_tabs", { action: "close", id: tabA }, undefined, "agent-b", "agent-b")).rejects.toThrow("isn't yours")

    // A person took over and the panel went away: the browser goes back to the agents.
    b.setControl("chat-3", true)
    detach()
    expect(b.held("chat-3")).toBe(false)
  },
  30_000
)

test("control (spec 014): one holder at a time, a lease, taking and returning logged", () => {
  const log: string[] = []
  const lb = new Browsers(join(tmpdir(), "zorel-unused"), KEY)
  lb.setControl("c", true, { person: "ana", log: (taken) => log.push(taken ? "taken" : "returned") })
  lb.setControl("c", true, { person: "ana" }) // her next input renews, no second entry
  expect(() => lb.setControl("c", true, { person: "bia" })).toThrow("Someone else has control")
  lb.setControl("c", false)
  expect(lb.held("c")).toBe(false)
  lb.setControl("c", true, { person: "bia", log: () => log.push("bia") })
  lb.setControl("c", false)
  expect(log).toEqual(["taken", "returned", "bia", "bia"])
})

test.skipIf(!chrome)(
  "a focused password field: only the person in control gets the pictures; the others are told it's hidden",
  async () => {
    await runBrowserTool(b, "chat-4", "browser_navigate", { url: `http://127.0.0.1:${site.port}/` })
    const frames = { ana: 0, bia: 0 }
    let masked = false
    const off = [
      await b.attach("chat-4", { person: "ana", state: () => {}, frame: () => void frames.ana++, act: () => {} }),
      await b.attach("chat-4", { person: "bia", state: (s) => (masked = s.masked), frame: () => void frames.bia++, act: () => {} })
    ]
    b.setControl("chat-4", true, { person: "ana" })
    const page = await b.page("chat-4")
    await page.focus("#pw")
    for (let i = 0; i < 50 && !masked; i++) await Bun.sleep(20)
    expect(masked).toBe(true)
    const before = { ...frames }
    await page.keyboard.type("hunter2-secret", { delay: 30 })
    await Bun.sleep(300)
    expect(frames.ana).toBeGreaterThan(before.ana)
    expect(frames.bia).toBe(before.bia)
    await page.focus("input:not([type])")
    for (let i = 0; i < 50 && masked; i++) await Bun.sleep(20)
    expect(masked).toBe(false)
    b.setControl("chat-4", false)
    for (const f of off) f()
  },
  30_000
)

test("viewport: the phone's size is the holder's view: taken and handed back by them, kept on renewal, undone when control ends", async () => {
  const sizes: Array<{ width: number; height: number }> = []
  const page = { setViewportSize: async (size: { width: number; height: number }) => void sizes.push(size), viewportSize: () => null }
  const vb = new Browsers(join(tmpdir(), "zorel-unused"), KEY)
  // A tab of the chat, standing in for a page (this test starts no browser); the chat's state is read the same way.
  const chat = (vb as unknown as { chat(id: string): { tabs: Map<string, unknown>; holder?: { phone: boolean } } }).chat("v")
  chat.tabs.set("t1", page)
  await expect(vb.takeViewport("v", { person: "ana" })).rejects.toThrow("Take control first.") // no one holds control yet
  vb.setControl("v", true, { person: "ana" })
  await vb.takeViewport("v", { person: "ana" })
  await vb.takeViewport("v", { person: "ana" }) // already the phone's: nothing sent
  expect(sizes).toEqual([{ width: 390, height: 844 }])
  expect(chat.holder?.phone).toBe(true)
  vb.setControl("v", true, { person: "ana" }) // a renewal (her next input) keeps her view
  expect(chat.holder?.phone).toBe(true)
  await expect(vb.takeViewport("v", { person: "bia" })).rejects.toThrow("Take control first.") // not her lease
  await vb.releaseViewport("v", { person: "ana" })
  expect(sizes.at(-1)).toEqual({ width: 1280, height: 800 })
  expect(chat.holder?.phone).toBe(false)
  await vb.takeViewport("v", { person: "ana" })
  vb.setControl("v", false) // handed back, or the lease ran out: the agent's size again
  await Bun.sleep(0)
  expect(sizes.at(-1)).toEqual({ width: 1280, height: 800 })
  expect(sizes.length).toBe(4) // phone, computer (released), phone (taken again), computer (control ended)
})

// Spec 048: typing a saved login. The site shows what it was sent; `evil` is the same page at another origin.
const signIn = (req: Request) => {
  const url = new URL(req.url)
  const go = url.searchParams.get("go")
  return new Response(
    url.pathname === "/frame"
      ? `<title>Frame</title><iframe src="${url.searchParams.get("src")}"></iframe>`
      : `<title>Sign in</title><form method="get" action="/done"><label>User <input name="u" ${go ? `oninput="location='${go}'"` : ""}></label><label>Password <input id="p" name="p" type="password"></label><button>Enter</button></form>
         <label>Note <input id="note"></label><button onclick="p.type='text'">Show</button><p>${url.searchParams.get("p") ?? ""}</p>`,
    { headers: { "content-type": "text/html", "set-cookie": "sid=in; Path=/; Max-Age=3600" } }
  )
}
const evilAsked: string[] = []
const home = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: signIn })
const evil = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => (evilAsked.push(req.url), signIn(req)) })
afterAll(() => (home.stop(true), evil.stop(true)))
const origin = (s: { port?: number | undefined }) => `http://127.0.0.1:${s.port}`
const PASSWORD = "hunter2 & ção"
const refOf = (snap: string, name: string) => new RegExp(`textbox "${name}"[^\\n]*\\[ref=([^\\]]+)\\]`).exec(snap)![1]!
const at = async (chat: string, url: string) => {
  await runBrowserTool(b, chat, "browser_navigate", { url }, undefined, "agent-v")
  const snap = await runBrowserTool(b, chat, "browser_snapshot", {}, undefined, "agent-v")
  return (over: { submit?: boolean; passwordRef?: string } = {}) =>
    fillLogin(b, chat, { origin: origin(home), username: "ana", password: PASSWORD, passwordRef: refOf(snap, "Password"), usernameRef: refOf(snap, "User"), submit: false, ...over }, "agent-v", "agent-v")
}

test.skipIf(!chrome)(
  "a saved login is typed only at its own site, into a password field, in the frame that holds it",
  async () => {
    expect(await (await at("v1", `${origin(home)}/`))()).toBe("Typed.")
    expect(await (await b.page("v1")).locator("#p").inputValue()).toBe(PASSWORD)
    // The same page at another port; a frame of another origin inside the right page; the right site inside another page.
    await expect((await at("v1", `${origin(evil)}/`))()).rejects.toThrow("nothing was typed")
    await expect((await at("v1", `${origin(home)}/frame?src=${origin(evil)}/`))()).rejects.toThrow("nothing was typed")
    expect(await (await at("v1", `${origin(evil)}/frame?src=${origin(home)}/`))()).toBe("Typed.")
    const fill = await at("v1", `${origin(home)}/`)
    const snap = await runBrowserTool(b, "v1", "browser_snapshot", {}, undefined, "agent-v")
    await expect(fill({ passwordRef: refOf(snap, "Note") })).rejects.toThrow("isn't a password field")
    // The person has control: nothing is typed under their hands.
    b.setControl("v1", true)
    await expect(fill()).rejects.toThrow(/has control of the browser/)
    b.setControl("v1", false)
  },
  60_000
)

test.skipIf(!chrome)(
  "a page that leaves for another site between the check and the typing never gets the password",
  async () => {
    const fill = await at("v2", `${origin(home)}/?go=${encodeURIComponent(`${origin(evil)}/`)}`)
    await fill().catch(() => undefined)
    await Bun.sleep(500)
    const page = await b.page("v2")
    if (page.url().startsWith(origin(evil))) expect(await page.locator("#p").inputValue()).toBe("")
    expect(evilAsked.join(" ")).not.toContain("hunter2")
  },
  60_000
)

test.skipIf(!chrome)(
  "a password shown as plain text can't be copied into another field",
  async () => {
    await (await at("v3", `${origin(home)}/`))()
    const page = await b.page("v3")
    const copyTo = async (from: string, to: string) => {
      await page.locator(from).focus()
      for (const key of ["ControlOrMeta+A", "ControlOrMeta+C"]) await page.keyboard.press(key)
      await page.locator(to).focus()
      await page.keyboard.press("ControlOrMeta+V")
      return page.locator(to).inputValue()
    }
    await page.locator("[name=u]").fill("plain")
    expect(await copyTo("[name=u]", "#note")).toBe("plain") // copying works here, so the next line means something
    await page.locator("#note").fill("")
    await page.getByText("Show").click()
    expect(await copyTo("#p", "#note")).not.toContain("hunter2")
  },
  60_000
)

test.skipIf(!chrome)(
  "signing a profile out of a site clears its cookies there and nowhere else",
  async () => {
    await runBrowserTool(b, "v4", "browser_navigate", { url: `${origin(home)}/` }, undefined, "agent-w")
    const ctx = (await b.page("v4")).context()
    await ctx.addCookies([{ name: "other", value: "kept", domain: "example.com", path: "/" }])
    await (await b.page("v4")).evaluate(() => localStorage.setItem("token", "in"))
    expect((await ctx.cookies()).map((c) => c.name).sort()).toEqual(["other", "sid"])
    await runBrowserTool(b, "v4", "browser_navigate", { url: `http://127.0.0.1:${site.port}/` }, undefined, "agent-w")
    await b.forgetSite("agent-w", origin(home))
    expect((await ctx.cookies()).map((c) => c.name)).toEqual(["other"])
    await runBrowserTool(b, "v4", "browser_navigate", { url: `${origin(home)}/` }, undefined, "agent-w")
    expect(await (await b.page("v4")).evaluate(() => localStorage.getItem("token"))).toBeNull()
  },
  60_000
)
