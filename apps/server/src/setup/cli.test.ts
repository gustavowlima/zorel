import { expect, test } from "bun:test"
import { setLocale } from "@zorel/i18n"
import { Effect } from "effect"
import { pretend } from "../fixtures/pretend-machine"
import { attend } from "./auto"
import { status, update } from "./cli"
import type { Installed } from "./plan"

setLocale("en")
const was: Installed = { method: "docker", access: "proxy", url: "https://z.example.com", language: "en", version: "0.8.5" }
const release = (version: string) => ({ version, image: "z", bundles: { x64: "", arm64: "" } })
function machine(latest: string, apply: (m: ReturnType<typeof pretend>) => void = () => {}) {
  const m = pretend()
  m.update.saved = was
  m.update.release = release(latest)
  m.update.service = attend // what systemd starts
  m.update.apply = () => Effect.sync(() => apply(m))
  return m
}

test("zorel update asks the machine's service and says what it ended in", async () => {
  const done = machine("0.8.6", (m) => { m.update.saved = { ...was, version: "0.8.6" }; m.update.told.push({ state: "done", version: "0.8.6", reason: null, at: 1 }) })
  expect(await done.do(update(was))).toEqual({ ok: true, text: "Zorel is now on 0.8.6." })
  expect(await machine("0.8.5").do(update(was))).toEqual({ ok: true, text: "Zorel is already on the latest version (0.8.5)." })
  const undone = machine("0.8.6", (m) => m.update.told.push({ state: "undone", version: "0.8.6", reason: "boom", at: 1 }))
  expect(await undone.do(update(was))).toEqual({ ok: false, text: "The new version didn't start, so the previous one is back as it was. Reason: boom" })
  const unsigned = machine("0.8.6")
  unsigned.update.release = undefined
  expect((await unsigned.do(update(was))).text).toContain("isn't signed")
})

test("zorel status: version, address and how the last update went", async () => {
  const m = machine("0.8.5")
  expect(await m.do(status(was))).toBe("Zorel 0.8.5 · running\nhttps://z.example.com\nLast update: none yet")
  m.update.told.push({ state: "failed", version: null, reason: "no network", at: 1 })
  expect(await m.do(status(was))).toContain("Reason: no network")
})
