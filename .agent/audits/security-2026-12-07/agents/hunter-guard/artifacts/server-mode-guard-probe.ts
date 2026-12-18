import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunHttpServer } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/node_modules/@effect/platform-bun/src/index.ts"
import { Cause, Effect, Fiber, Layer, Stream } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/node_modules/effect/src/index.ts"
import { HttpRouter } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/node_modules/effect/src/http/index.ts"
import { Actor } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/src/access.ts"
import { Accounts } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/src/accounts.ts"
import { Audit } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/src/audit.ts"
import { makeAuth, migrateAuth } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/src/auth.ts"
import { BrowserService } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/src/browser.ts"
import { DataDir, DbPath } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/src/chat.ts"
import { Store } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/src/db.ts"
import { serverIdentity } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/src/devices.ts"
import { Engines } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/src/engines.ts"
import { AppLive } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/src/main.ts"
import { Pricing } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/src/pricing.ts"
import { Runtime } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/src/runtime.ts"
import { Secrets } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/src/secrets.ts"
import { serverModeFrom } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/src/server-mode.ts"
import { serverRoutes } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/src/server-routes.ts"
import { Tools } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/src/tools.ts"
import { Workspace } from "/Volumes/Gustavo_SSD/dev/zero/apps/server/src/workspace.ts"
const s0 = Bun.serve({ port: 0, fetch: () => new Response("") }); const port = s0.port as number; void s0.stop(true)
const base = `http://localhost:${port}`
const dir = mkdtempSync(join(tmpdir(), "zorel-sec-"))
const dbPath = join(dir, "zorel.db")
const m = serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: base, ZOREL_LISTEN: `127.0.0.1:${port}` })!
const a = makeAuth({ dbPath, secret: "t".repeat(43), mode: m })
const identity = await serverIdentity(undefined, async () => {})
await migrateAuth(a)
const store = Store.layer(dbPath)
const secrets = Layer.provideMerge(Secrets.memory(), store)
const NoEngines = Layer.succeed(Engines, { run: () => Stream.empty } as never)
const core = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(NoEngines, Tools.layer), secrets), DataDir.layer(dir), DbPath.layer(dbPath))
const services = Layer.mergeAll(Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed({}), Audit.layer, BrowserService.layer), core)), Actor.local)
const server = AppLive(serverRoutes(m, a, identity)).pipe(HttpRouter.serve, Layer.provide(services), Layer.provide(BunHttpServer.layer({ port, hostname: "127.0.0.1" })))
let failed = ""
const fiber = Effect.runFork(Layer.launch(server).pipe(Effect.tapCause((c) => Effect.sync(() => (failed = Cause.pretty(c))))))
for (let i = 0; i < 500 && !failed && !(await fetch(`${base}/api/server`).catch(() => null)); i++) await Bun.sleep(20)
if (failed) { console.log("FAILED", failed); process.exit(1) }
const raw = async (target: string) => {
  let out = ""
  const sock = await Bun.connect({ hostname: "127.0.0.1", port, socket: { data(_s, d) { out += d.toString() }, open() {}, close() {}, error() {} } })
  sock.write(`GET ${target} HTTP/1.1\r\nHost: localhost:${port}\r\nConnection: close\r\n\r\n`)
  await Bun.sleep(700); return out.split("\r\n")[0] + " | " + out.split("\r\n\r\n")[1]?.slice(0, 120)
}
for (const t of ["/api/chats", "/API/chats", "//api/chats", "/%61pi/chats", "/api/terminals?chat=nope", "/API/terminals?chat=nope", "/api/processes", "/API/processes", "/api/audit", "/API/audit", "/api/workspace/export", "/API/workspace/export"]) console.log(t, "=>", (await raw(t)).slice(0, 110).replace(/[^ -~]/g, "."))
await Effect.runPromise(Fiber.interrupt(fiber)).catch(() => {}); process.exit(0)
