import { BunServices } from "@effect/platform-bun"
import { afterAll, expect, test } from "bun:test"
import { Effect, Exit, Fiber, Scope } from "effect"
import { randomBytes } from "node:crypto"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Browsers, makeBrowsers } from "./browser"
import { dial, egressProxy, type LocalPort, requestOf } from "./egress-proxy"

// What only this machine should reach, and a site that sends browsers there in every way a page can.
const inside: string[] = []
const canary = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: (req, srv) => {
    inside.push(new URL(req.url).pathname)
    return srv.upgrade(req) ? undefined : new Response("SECRET", { headers: { "access-control-allow-origin": "*" } })
  },
  websocket: { message() {} }
})
const local = `127.0.0.1:${canary.port}`
const big = randomBytes(3 * 1024 * 1024)
const site = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    const { pathname } = new URL(req.url)
    if (pathname === "/redirect") return Response.redirect(`http://${local}/redirected`, 302)
    if (pathname === "/big") return new Response(big)
    if (pathname === "/echo") return new Response(await req.bytes())
    return new Response(
      `<title>site</title><img src="/redirect"><img src="http://${local}/img"><img src="http://rebind.test:${canary.port}/rebind"><script>
        fetch("/redirect").catch(() => {}); fetch("http://localhost:${canary.port}/fetch").catch(() => {})
        new WebSocket("ws://${local}/ws"); navigator.sendBeacon("http://${local}/beacon", "x")
        fetch("/big").then((r) => r.arrayBuffer()).then(async (b) => {
          const back = await (await fetch("/echo", { method: "POST", body: b })).arrayBuffer()
          document.title = "done " + b.byteLength + " " + back.byteLength
        })</script>`,
      { headers: { "content-type": "text/html" } }
    )
  }
})
afterAll(() => {
  canary.stop(true)
  site.stop(true)
})

// The site's name answers a public address, dialled as the test's own server; a rebinding name answers public first.
const PUBLIC = "93.184.216.34"
const dialled: string[] = []
let asked = 0
const egress = (local?: LocalPort) =>
  egressProxy(
    (host) => Effect.sync(() => (host === "site.test" ? [PUBLIC] : host === "rebind.test" ? (asked++ === 0 ? [PUBLIC] : ["127.0.0.1"]) : [])),
    (address, port, browser) => {
      if (address === "127.0.0.1" || address === "::1") return dial(address, port, browser)
      dialled.push(address)
      return dial("127.0.0.1", site.port!, browser)
    },
    undefined,
    local
  )
const withBrowsers = async (work: (b: Browsers) => Promise<void>) => {
  const own = Scope.makeUnsafe()
  try {
    await work(await Effect.runPromise(makeBrowsers(mkdtempSync(join(tmpdir(), "zorel-egress-")), randomBytes(32), egress).pipe(Effect.provideService(Scope.Scope, own), Effect.provide(BunServices.layer))))
  } finally {
    await Effect.runPromise(Scope.close(own, Exit.void))
  }
}

test("a request is read whole or waited for; anything but CONNECT is refused", () => {
  const ask = Uint8Array.of(5, 1, 0, 5, 1, 0, 3, 3, 97, 46, 98, 1, 187, 22)
  expect(requestOf(ask)).toEqual({ host: "a.b", port: 443, rest: Uint8Array.of(22) })
  for (let n = 0; n < ask.length - 1; n++) expect(requestOf(ask.subarray(0, n))).toBe("more")
  expect(requestOf(Uint8Array.of(5, 1, 0, 5, 1, 0, 1, 127, 0, 0, 1, 0, 80))).toMatchObject({ host: "127.0.0.1", port: 80 })
  expect(requestOf(Uint8Array.of(5, 1, 0, 5, 1, 0, 4, ...Array(15).fill(0), 1, 0, 80))).toMatchObject({ host: "0:0:0:0:0:0:0:1" })
  expect(requestOf(Uint8Array.of(5, 1, 0, 5, 2, 0, 1, 1, 1, 1, 1, 0, 80))).toBe("bad") // BIND
  expect(requestOf(new TextEncoder().encode("GET / HTTP/1.1"))).toBe("bad")
})

test("the server's browser reaches a public site and nothing inside, by redirect, name, WebSocket or beacon", () =>
  withBrowsers(async (b) => {
    const page = await Effect.runPromise(b.page("c1"))
    await page.goto("http://site.test/")
    await page.waitForFunction("document.title.startsWith('done')", undefined, { timeout: 15_000 })
    expect(await page.title()).toBe(`done ${big.length} ${big.length}`) // megabytes pass whole, both ways
    await expect(page.goto("http://site.test/redirect")).rejects.toThrow()
    await expect(page.goto(`http://${local}/direct`)).rejects.toThrow()
    await page.goto(`http://rebind.test/again`).catch(() => undefined) // its second answer is this machine
    expect(inside).toEqual([])
    expect(dialled.every((a) => a === PUBLIC)).toBe(true) // it connects to the address it checked
  }), 60_000)

test("a browser reaches the previews of its own chats, and no other port or browser does", () =>
  withBrowsers(async (b) => {
    b.previewsBy((chats, port) => Effect.succeed(chats.includes("c1") && port === canary.port))
    const mine = await Effect.runPromise(b.page("c1", undefined, "rafa--ana"))
    await mine.goto(`http://localhost:${canary.port}/preview`)
    expect(await mine.textContent("body")).toBe("SECRET")
    expect(inside.splice(0)).toContain("/preview")
    await expect(mine.goto(`http://localhost:${site.port}/`)).rejects.toThrow() // a local port that isn't a preview
    await expect(mine.goto(`http://rebind.test:${canary.port}/named`)).rejects.toThrow() // a name that points here
    const other = await Effect.runPromise(b.page("c2", undefined, "lia--ana"))
    await expect(other.goto(`http://localhost:${canary.port}/other`)).rejects.toThrow()
    expect(inside).toEqual([])
  }), 60_000)

test("an address that answers once nobody waits is let go, and takes nothing of the browser's with it", async () => {
  const seen: string[] = []
  const slow = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {}, open: () => void seen.push("open"), end: () => void seen.push("end"), close: () => void seen.push("close") } })
  const browser = { waiting: [], ending: false }
  await Effect.runPromise(Fiber.interrupt(Effect.runFork(dial("127.0.0.1", slow.port, browser))))
  for (let i = 0; i < 100 && !seen.includes("close"); i++) await Bun.sleep(20)
  expect(seen).toContain("close")
  expect(browser.ending).toBe(false)
  slow.stop(true)
})
