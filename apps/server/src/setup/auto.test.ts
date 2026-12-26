import { afterEach, beforeEach, expect, test } from "bun:test"
import { Effect } from "effect"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { installed, pretend } from "../fixtures/pretend-machine"
import { applyNew, attend } from "./auto"

const image = `ghcr.io/gustavowlima/zorel@sha256:${"a".repeat(64)}`
const release = (version: string) => ({ version, image, bundles: { x64: "b".repeat(64), arm64: "c".repeat(64) } })
const was = process.env.ZOREL_VERSION
beforeEach(() => { process.env.ZOREL_VERSION = "v0.9.0" }) // the new version's program
afterEach(() => { if (was === undefined) delete process.env.ZOREL_VERSION; else process.env.ZOREL_VERSION = was })

function asked(starts?: Parameters<typeof pretend>[0]) {
  const m = pretend(starts)
  m.update.asked = true
  m.update.saved = { method: "docker", access: "proxy", url: installed.url, language: "en", version: "0.8.4" }
  m.update.release = release("0.9.0")
  m.update.apply = (ref) => applyNew(ref, Effect.never)
  return m
}
const states = (m: ReturnType<typeof pretend>) => m.update.told.map((s) => s.state)

test("asked for, the signed release is installed by its own program, and the next one will be attended by it", async () => {
  const m = asked()
  await m.do(attend)
  expect(states(m)).toEqual(["downloading", "downloading", "installing", "done"])
  expect(m.update.told.at(-1)).toMatchObject({ version: "0.9.0", reason: null })
  expect(m.update.pulled).toEqual([image]) // by its digest
  expect(m.update.saved).toMatchObject({ version: "0.9.0", previous: { version: "0.8.4" } })
  expect(m.update.enabled).toBe(1)
  expect(m.on.get("zorel-old")?.image).toBe("old")
})

test("a new version that doesn't start is undone, with what it said; the program in charge stays the one before", async () => {
  const m = asked({ up: false })
  await m.do(attend)
  expect(m.update.told.at(-1)).toMatchObject({ state: "undone", version: "0.9.0", reason: "boom" })
  expect(m.on.get("zorel")).toEqual({ image: "old", running: true })
  expect(m.db()).toBe("old data")
  expect(m.update.enabled).toBe(0)
  expect(m.update.saved.version).toBe("0.8.4")
})

test("nothing is touched by a release that isn't signed, is older or the same, or when nobody asked", async () => {
  for (const [r, end] of [[undefined, "failed"], [release("0.8.3"), "done"], [release("0.8.4"), "done"]] as const) {
    const m = asked()
    m.update.release = r
    await m.do(attend)
    expect(states(m).at(-1)).toBe(end)
    expect(m.update.pulled).toEqual([])
    expect(m.on.get("zorel")).toEqual({ image: "old", running: true })
  }
  const quiet = asked()
  quiet.update.asked = false
  await quiet.do(attend)
  expect(states(quiet)).toEqual([])
})

test("the new program dying halfway through the swap leaves the version before running", async () => {
  const m = asked()
  m.update.apply = () => Effect.sync(() => {
    m.update.told.push({ state: "installing", version: "0.9.0", reason: null, at: 1 })
    mkdirSync(dirname(m.journal), { recursive: true })
    writeFileSync(m.journal, "aside")
    m.on.set("zorel-old", { image: "old", running: false })
    m.on.delete("zorel")
  })
  await m.do(attend)
  expect(m.update.told.at(-1)?.state).toBe("undone")
  expect(m.on.get("zorel")).toEqual({ image: "old", running: true })
})

test("at boot, an update that never came to an end is said to have failed", async () => {
  const m = asked()
  m.update.asked = false
  m.update.told.push({ state: "downloading", version: "0.9.0", reason: null, at: 1 })
  await m.do(attend)
  expect(m.update.told.at(-1)).toMatchObject({ state: "failed", version: "0.9.0" })
})
