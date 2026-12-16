import { afterAll, expect, test } from "bun:test"
import { compare, serverVersion } from "./server-version.ts"

const was = process.env.ZOREL_SERVER
afterAll(() => {
  if (was === undefined) delete process.env.ZOREL_SERVER
  else process.env.ZOREL_SERVER = was
})

test("behind only when a newer version is out; unknown is never behind", () => {
  expect(compare("0.7.4", "0.10.0").behind).toBe(true)
  expect(compare("0.7.5", "0.7.4").behind).toBe(false) // a pre-release ahead of the latest
  expect(compare("0.7.4", "0.7.4").behind).toBe(false)
  expect(compare("0.7.4", undefined).behind).toBe(false)
  expect(compare(undefined, "0.7.4").behind).toBe(false)
})

test("the latest comes from the release page's redirect, read once; nothing is asked off a hosted server", async () => {
  let asked = 0
  const get = (async () => {
    asked++
    return new Response(null, { status: 302, headers: { location: "https://github.com/x/y/releases/tag/v0.8.0" } })
  }) as unknown as typeof fetch
  delete process.env.ZOREL_SERVER
  expect(await serverVersion(get, "0.7.4")).toEqual({ current: null, latest: null, behind: false })
  expect(asked).toBe(0)
  process.env.ZOREL_SERVER = "1"
  expect(await serverVersion(get, "0.7.4")).toEqual({ current: "0.7.4", latest: "0.8.0", behind: true })
  await serverVersion(get, "0.7.4")
  expect(asked).toBe(1)
})
