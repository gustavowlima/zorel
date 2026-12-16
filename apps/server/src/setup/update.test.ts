import { BunServices } from "@effect/platform-bun"
import { expect, test } from "bun:test"
import { Deferred, Effect, Fiber, Layer } from "effect"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Installed } from "./plan.ts"
import { Machine, SetupFailed } from "./system.ts"
import { copyDb, forgetPrevious, hasPrevious, revert, update } from "./update.ts"

const run = <A, E>(work: Effect.Effect<A, E, BunServices.BunServices>) => Effect.runPromise(Effect.provide(work, BunServices.layer))

test("the database set aside comes back exactly: its WAL too, and nothing of the failed version's", async () => {
  const data = mkdtempSync(join(tmpdir(), "zorel-update-"))
  const copy = join(data, "before-update")
  mkdirSync(join(data, "backups"))
  writeFileSync(join(data, "zorel.db"), "good", { mode: 0o640 })
  writeFileSync(join(data, "zorel.db-wal"), "pending")
  writeFileSync(join(data, "vault.json"), "kept")
  await run(copyDb(data, copy))
  expect(readdirSync(copy).sort()).toEqual(["zorel.db", "zorel.db-wal"])
  expect(statSync(copy).mode & 0o777).toBe(0o700)

  writeFileSync(join(data, "zorel.db"), "half migrated")
  writeFileSync(join(data, "zorel.db-wal"), "new")
  writeFileSync(join(data, "zorel.db-shm"), "new")
  await run(copyDb(copy, data))
  expect(readFileSync(join(data, "zorel.db"), "utf8")).toBe("good")
  expect(statSync(join(data, "zorel.db")).mode & 0o777).toBe(0o640) // the server that opens it isn't root
  expect(readFileSync(join(data, "zorel.db-wal"), "utf8")).toBe("pending")
  expect(readdirSync(data)).not.toContain("zorel.db-shm") // it belongs to the failed version's file
  expect(readFileSync(join(data, "vault.json"), "utf8")).toBe("kept")
})

// A pretend machine with Docker: its containers by name (the image each runs, and whether it is on), and what each
// image does to the database as it starts.
const installed: Installed = { method: "docker", access: "proxy", url: "https://z.example.com", language: "en", image: "new" }
function pretend(starts: { readonly up: boolean; readonly slow?: boolean } = { up: true }) {
  const root = mkdtempSync(join(tmpdir(), "zorel-machine-"))
  const data = join(root, "data")
  mkdirSync(data)
  writeFileSync(join(data, "zorel.db"), "old data")
  const on = new Map<string, { image: string; running: boolean }>([["zorel", { image: "old", running: true }]])
  const started = Deferred.makeUnsafe<void>()
  const ok = (out = "") => ({ ok: true, out })
  const no = { ok: false, out: "no such container" }
  const docker: Record<string, (args: ReadonlyArray<string>) => { ok: boolean; out: string }> = {
    volume: () => ok(data),
    inspect: ([name = ""]) => (on.has(name) ? ok() : no),
    stop: (a) => (on.has(a.at(-1)!) ? (on.set(a.at(-1)!, { ...on.get(a.at(-1)!)!, running: false }), ok()) : no),
    start: ([name = ""]) => (on.has(name) ? (on.set(name, { ...on.get(name)!, running: true }), ok()) : no),
    rename: ([from = "", to = ""]) => {
      const c = on.get(from)
      if (!c || on.has(to)) return no
      on.delete(from)
      on.set(to, c)
      return ok()
    }
  }
  const exec = ([, verb = "", ...args]: ReadonlyArray<string>) => Effect.sync(() => docker[verb]!(args))
  const machine = {
    backup: join(root, "backup"),
    run: exec,
    must: (cmd: ReadonlyArray<string>) => Effect.flatMap(exec(cmd), (r) => (r.ok ? Effect.succeed(r.out) : Effect.fail(new SetupFailed({ reason: cmd.join(" ") })))),
    dropContainer: (name: string) => Effect.sync(() => void on.delete(name)),
    runContainer: (_url: string, image: string) =>
      Effect.sync(() => {
        on.set("zorel", { image, running: true })
        writeFileSync(join(data, "zorel.db"), "ruined")
        Deferred.doneUnsafe(started, Effect.void as never)
      }),
    waitUp: () => Effect.suspend(() => (on.get("zorel")?.image === "old" || starts.up ? Effect.succeed({ needsOwner: false }) : starts.slow ? Effect.never : Effect.succeed(undefined))),
    lastLogs: () => Effect.succeed("boom"),
    placeProgram: () => Effect.die("not here"),
    startDirect: () => Effect.die("not here"),
    ownEnv: Effect.die("not here")
  }
  const layer = Layer.provideMerge(Layer.succeed(Machine, machine as never), BunServices.layer)
  const db = () => readFileSync(join(data, "zorel.db"), "utf8")
  return { root, on, started, db, data, do: <A, E>(work: Effect.Effect<A, E, Machine | BunServices.BunServices>) => Effect.runPromise(Effect.provide(work, layer)), layer }
}
const asItWas = (m: ReturnType<typeof pretend>) => {
  expect(Object.fromEntries(m.on)).toEqual({ zorel: { image: "old", running: true } })
  expect(m.db()).toBe("old data")
}

test("an update that answers leaves the old version aside, to go back to once, with its data", async () => {
  const m = pretend()
  expect(await m.do(hasPrevious("docker"))).toBe(false)
  expect(await m.do(update(installed))).toEqual({ ok: true })
  expect(Object.fromEntries(m.on)).toEqual({ zorel: { image: "new", running: true }, "zorel-old": { image: "old", running: false } })
  expect(await m.do(hasPrevious("docker"))).toBe(true)
  writeFileSync(join(m.data, "zorel.db"), "today's data")
  const aside = await m.do(revert(installed))
  asItWas(m)
  expect(readFileSync(join(aside, "zorel.db"), "utf8")).toBe("today's data")
  expect(await m.do(hasPrevious("docker"))).toBe(false)
  await m.do(forgetPrevious("docker", true))
  expect(existsSync(join(m.root, "backup"))).toBe(false)
})

test("a version that doesn't answer is undone: the old one is on again, with its data, and the reason told", async () => {
  const m = pretend({ up: false })
  expect(await m.do(update(installed))).toEqual({ ok: false, left: false, reason: "boom" })
  asItWas(m)
})

test("leaving halfway puts the old version back before anything else happens", async () => {
  const m = pretend({ up: false, slow: true })
  expect(await m.do(update(installed, Deferred.await(m.started)))).toEqual({ ok: false, left: true, reason: "" })
  asItWas(m)
})

test("so does being cut off from outside", async () => {
  const m = pretend({ up: false, slow: true })
  await m.do(
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(update(installed))
      yield* Deferred.await(m.started)
      yield* Fiber.interrupt(fiber)
    })
  )
  asItWas(m)
})

test("an update cut short by a power loss is picked up from the version that worked", async () => {
  const m = pretend()
  m.on.set("zorel-old", m.on.get("zorel")!)
  m.on.delete("zorel")
  expect(await m.do(update(installed))).toEqual({ ok: true })
  expect(m.on.get("zorel-old")?.image).toBe("old")
})
