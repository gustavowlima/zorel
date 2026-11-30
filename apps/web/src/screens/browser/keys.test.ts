import { expect, test } from "vitest"
import { agentOf, doingKey, isYours, keyFrame } from "./keys"

const k = (key: string, over: Partial<Parameters<typeof keyFrame>[0]> = {}) => keyFrame({ key, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...over })

test("keys go as Playwright names them", () => {
  expect(k("a")).toEqual({ t: "text", text: "a" })
  expect(k("Enter")).toEqual({ t: "key", key: "Enter" })
  expect(k("a", { ctrlKey: true })).toEqual({ t: "key", key: "Control+A" })
  expect(k("Tab", { shiftKey: true })).toEqual({ t: "key", key: "Shift+Tab" })
  expect(k(" ")).toEqual({ t: "key", key: "Space" })
  expect(k("F5")).toEqual({ t: "key", key: "F5" })
  expect(k("Shift")).toBeNull()
})

test("owners and tools are read as the web does", () => {
  expect(isYours("you")).toBe(true)
  expect(isYours("you--p1")).toBe(true)
  expect(isYours("a1")).toBe(false)
  expect(agentOf("a1--p1")).toBe("a1")
  expect(doingKey("browser_click")).toBe("browser.doing.click")
  expect(doingKey("whatever")).toBe("browser.doing.steps")
})
