import { expect, test } from "bun:test"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { BunServices } from "@effect/platform-bun"
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { askForUpdate, compare, makeUpdateLater, serverUpdate, serverVersion } from "./server-version"

test("behind only when a newer version is out; unknown is never behind", () => {
  expect(compare("0.7.4", "0.10.0").behind).toBe(true)
  expect(compare("0.7.5", "0.7.4").behind).toBe(false) // a pre-release ahead of the latest
  expect(compare("0.7.4", "0.7.4").behind).toBe(false)
  expect(compare("0.7.4", null).behind).toBe(false)
})

test("the latest comes from the release page's redirect, read once; nothing is asked off a hosted server", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      let asked = 0
      const get = (async () => {
        asked++
        return new Response(null, { status: 302, headers: { location: "https://github.com/x/y/releases/tag/v0.8.0" } })
      }) as unknown as typeof fetch
      expect(yield* yield* serverVersion(get, { ZOREL_VERSION: "0.7.4" })).toEqual({ current: null, latest: null, behind: false })
      expect(yield* yield* serverVersion(get, { ZOREL_SERVER: "1" })).toEqual({ current: null, latest: null, behind: false }) // run from the code
      expect(asked).toBe(0)
      const check = yield* serverVersion(get, { ZOREL_SERVER: "1", ZOREL_VERSION: "v0.7.4" })
      expect(yield* check).toEqual({ current: "0.7.4", latest: "0.8.0", behind: true })
      yield* check
      expect(asked).toBe(1)
      const offline = yield* serverVersion((() => Promise.reject(new Error("offline"))) as unknown as typeof fetch, { ZOREL_SERVER: "1", ZOREL_VERSION: "0.7.4" })
      expect(yield* offline).toEqual({ current: "0.7.4", latest: null, behind: false })
    })
  ))

test("the update is asked for with an empty file, once, only where a service attends it, and told as it goes", async () => {
  const [data, dir] = [mkdtempSync(join(tmpdir(), "zorel-data-")), mkdtempSync(join(tmpdir(), "zorel-upd-"))]
  const request = join(data, "update-request")
  const how = () => Effect.runPromise(Effect.provide(serverUpdate(data, dir), BunServices.layer))
  const ask = () => Effect.runPromise(Effect.provide(askForUpdate(data, dir), BunServices.layer))
  const tell = (state: string, at = Date.now()) => writeFileSync(join(dir, "status.json"), JSON.stringify({ state, version: "0.9.0", reason: null, at }))
  expect(await how()).toBeUndefined()
  expect(await ask()).toBe(false)
  expect(existsSync(request)).toBe(false)

  tell("idle")
  expect(await ask()).toBe(true)
  expect(readFileSync(request, "utf8")).toBe("")
  expect(await how()).toMatchObject({ state: "downloading" })
  expect(await ask()).toBe(false)
  utimesSync(request, new Date(0), new Date(0)) // nobody took it
  expect(await how()).toMatchObject({ state: "failed" })
  expect(await ask()).toBe(true) // so it can be asked again

  rmSync(request)
  tell("installing")
  expect(await how()).toMatchObject({ state: "installing", version: "0.9.0" })
  expect(await ask()).toBe(false)
  tell("installing", 1)
  expect(await how()).toMatchObject({ state: "failed" })
})

test("an update asked for during a call waits for it to end, runs once, and can be called off", () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    let busy = true
    let asked = 0
    const later = yield* makeUpdateLater(() => busy, Effect.sync(() => ++asked))
    yield* later.start
    yield* later.start // twice is once
    yield* TestClock.adjust("1 minute")
    expect([later.waiting(), asked]).toEqual([true, 0])
    busy = false
    yield* TestClock.adjust("2 seconds")
    expect([later.waiting(), asked]).toEqual([false, 1])

    busy = true
    yield* later.start
    yield* later.cancel
    busy = false
    yield* TestClock.adjust("1 minute")
    expect([later.waiting(), asked]).toEqual([false, 1])
  })).pipe(Effect.provide(TestClock.layer())))
)
