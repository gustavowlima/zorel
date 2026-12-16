import { expect, test } from "bun:test"
import { Effect } from "effect"
import { compare, serverVersion } from "./server-version.ts"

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
