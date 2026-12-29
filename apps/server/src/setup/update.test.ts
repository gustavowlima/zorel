import { BunServices } from "@effect/platform-bun"
import { expect, test } from "bun:test"
import { Deferred, Effect, Fiber } from "effect"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { installed, pretend } from "../fixtures/pretend-machine"
import { copyDb, forgetPrevious, hasPrevious, revert, undoCut, update } from "./update"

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

const asItWas = (m: ReturnType<typeof pretend>) => {
  expect(Object.fromEntries(m.on)).toEqual({ zorel: { image: "old", running: true } })
  expect(m.db()).toBe("old data")
  expect(existsSync(m.journal)).toBe(false)
}

test("an update that answers leaves the old version aside, to go back to once, with its data", async () => {
  const m = pretend()
  expect(await m.do(hasPrevious("docker"))).toBe(false)
  expect(await m.do(update(installed))).toEqual({ ok: true })
  expect(m.replaced).toEqual(["zorel-old"]) // whose added settings the new one keeps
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

test("a power loss while the new version starts is undone at the next boot, with the database of before", async () => {
  const m = pretend({ up: false, slow: true })
  void m.do(update(installed)).catch(() => {}) // never comes back: the machine is off
  await m.do(Deferred.await(m.started))
  expect(readFileSync(m.journal, "utf8")).toBe("copied")
  expect(await m.do(undoCut("docker"))).toBe(true)
  asItWas(m)
  expect(await m.do(undoCut("docker"))).toBe(false)
})

test("cut before the database was copied, the copy of an earlier update is not put over today's", async () => {
  const m = pretend()
  await m.do(update(installed))
  m.on.delete("zorel-old")
  writeFileSync(join(m.data, "zorel.db"), "today's data")
  writeFileSync(m.journal, "aside")
  m.on.set("zorel-old", { image: "old", running: false })
  m.on.delete("zorel")
  expect(await m.do(undoCut("docker"))).toBe(true)
  expect(m.db()).toBe("today's data")
})

test("a link in the data folder is refused, and the version in use stays", async () => {
  const m = pretend()
  writeFileSync(join(m.root, "secret"), "root's")
  symlinkSync(join(m.root, "secret"), join(m.data, "zorel.db-wal"))
  const end = await m.do(update(installed))
  expect(end).toMatchObject({ ok: false, reason: expect.stringContaining("zorel.db-wal is not a file") })
  asItWas(m)
})
