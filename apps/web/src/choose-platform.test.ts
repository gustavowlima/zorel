import { expect, test } from "vitest"
import { choosePlatform } from "./choose-platform"
import type { Platform } from "./platform"

const fake = (kind: Platform["kind"]): Platform => ({ kind, call: () => Promise.reject(new Error("fake")), openChannel: () => ({ id: Promise.reject(new Error("fake")), mute() {} }), supports: () => true })

test("picks the web platform when __TAURI_INTERNALS__ is absent, without loading the Tauri one", async () => {
  let loaded = false
  const web = fake("web")
  const picked = await choosePlatform({}, () => {
    loaded = true
    return Promise.resolve(fake("tauri"))
  }, () => web)
  expect(picked).toBe(web)
  expect(loaded).toBe(false)
})

test("picks the Tauri platform when __TAURI_INTERNALS__ is present", async () => {
  const tauri = fake("tauri")
  expect(await choosePlatform({ __TAURI_INTERNALS__: {} }, () => Promise.resolve(tauri), () => fake("web"))).toBe(tauri)
})
