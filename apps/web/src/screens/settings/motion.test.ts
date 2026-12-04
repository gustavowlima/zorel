import { afterEach, expect, test, vi } from "vitest"
import { applyMotion, motionOn, saveMotion } from "./local-prefs.ts"

afterEach(() => { saveMotion(true); applyMotion(true) })

test("turning motion off marks the page and is remembered; on clears both", () => {
  saveMotion(false)
  applyMotion()
  expect(document.documentElement.dataset.motion).toBe("off")
  expect(motionOn()).toBe(false)
  saveMotion(true)
  applyMotion()
  expect(document.documentElement.dataset.motion).toBeUndefined()
  expect(motionOn()).toBe(true)
})

test("the window in the background marks the page away, and coming back clears it", async () => {
  const { pauseWhenAway } = await import("./local-prefs")
  const focus = vi.spyOn(document, "hasFocus").mockReturnValue(false)
  const stop = pauseWhenAway()
  expect(document.documentElement.dataset.away).toBe("")
  focus.mockReturnValue(true)
  window.dispatchEvent(new Event("focus"))
  expect(document.documentElement.dataset.away).toBeUndefined()
  stop()
  focus.mockRestore()
})
