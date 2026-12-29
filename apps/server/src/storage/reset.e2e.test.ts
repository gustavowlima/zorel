// The reset's route on the real local server, on a temp data folder: it answers only the desktop's own page, erases
// nothing by itself, and leaves the marker the next start acts on.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { BunHttpServer } from "@effect/platform-bun"
import { adminCheck } from "@zorel/contracts/capabilities"
import { SESSION_HEADER } from "@zorel/contracts/session"
import { Cause, Effect, Fiber, Layer, Stream } from "effect"
import { HttpRouter } from "effect/http"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Actor } from "#server/access/access"
import { Accounts } from "#server/accounts/accounts"
import { Audit } from "#server/access/audit"
import { BrowserService } from "#server/browser/browser"
import { DataDir, DbPath } from "./data-dir"
import { Connections } from "#server/connectors/connections"
import { Store } from "#server/db"
import { Engines } from "#server/engines"
import { AppLive, SESSION } from "#server/main"
import { freePort } from "#server/workspace/preview"
import { Pricing } from "#server/accounts/pricing"
import { applyPendingReset, sweepReset } from "./reset"
import { Runtime } from "#server/runtime"
import { Secrets } from "#server/secrets"
import { serverReady } from "#server/fixtures/server-ready"
import { Tools } from "#server/connectors/tools"
import { Workspace } from "#server/workspace/workspace"

const dir = mkdtempSync(join(tmpdir(), "zorel-reset-e2e-"))
const port = await freePort()
const base = `http://127.0.0.1:${port}`
const marker = join(dir, "reset-pending.json")
const parent = process.env.ZOREL_PARENT_PID
let stop = () => Promise.resolve()

beforeAll(async () => {
  const dbPath = join(dir, "zorel.db")
  const secrets = Layer.provideMerge(Secrets.memory({ OPENAI_API_KEY: "sk-the-value", "vault:v1": "the-password" }), Store.layer(dbPath))
  const NoEngines = Layer.succeed(Engines, { run: () => Stream.empty } as never)
  const core = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(NoEngines, Tools.layer), secrets), DataDir.layer(dir), DbPath.layer(dbPath))
  const services = Layer.mergeAll(Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed({}), Audit.layer, Connections.layer, BrowserService.layer), core)), Actor.local)
  let failed = ""
  const fiber = Effect.runFork(Layer.launch(AppLive().pipe(HttpRouter.serve, Layer.provide(services), Layer.provide(BunHttpServer.layer({ port, hostname: "127.0.0.1" })))).pipe(Effect.tapCause((c) => Effect.sync(() => (failed = Cause.pretty(c))))))
  stop = () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => undefined)
  await serverReady(base, { paths: ["/api/projects"], failed: () => failed })
}, 20_000)
afterAll(async () => {
  if (parent === undefined) delete process.env.ZOREL_PARENT_PID
  else process.env.ZOREL_PARENT_PID = parent
  await stop()
  rmSync(dir, { recursive: true, force: true })
})

const ask = (method: string, headers: Record<string, string> = { [SESSION_HEADER]: SESSION }) => fetch(`${base}/api/workspace/reset`, { method, headers })

test("only the desktop's own page may ask, and asking stops the work, keeps names only and erases at the next start", async () => {
  mkdirSync(join(dir, "worktrees", "p1", "c1"), { recursive: true })
  delete process.env.ZOREL_PARENT_PID
  expect((await ask("POST")).status).toBe(404) // an engine no app started
  process.env.ZOREL_PARENT_PID = String(process.pid)
  expect((await ask("POST", {})).status).toBe(403) // an agent, or any other program here: no session secret
  expect(adminCheck("POST", "/api/workspace/reset", { role: "member" })).toBe("admins_only") // what a phone is to this computer
  expect(await (await ask("GET")).json()).toEqual({ copies: 1 })
  expect(existsSync(marker)).toBe(false)

  expect((await ask("POST")).status).toBe(200)
  const kept = readFileSync(marker, "utf8")
  expect(JSON.parse(kept).secrets).toContain("vault:v1")
  expect(kept).not.toContain("the-password")
  expect(existsSync(join(dir, "zorel.db"))).toBe(true)

  await stop()
  const forgotten: string[] = []
  expect(await Effect.runPromise(applyPendingReset(dir, { forget: async (name) => forgotten.push(name), home: dir }))).toBe(true)
  await sweepReset(dir)
  expect(readdirSync(dir)).toEqual([])
  expect(forgotten).toContain("OPENAI_API_KEY")
}, 60_000)
