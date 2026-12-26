import { cleanup, render, screen } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, expect, test, vi } from "vitest"

const { never } = vi.hoisted(() => ({ never: () => new Promise<never>(() => {}) }))
// Any engine call the screens make that this test does not care about waits forever; the ones that return a stop function are explicit.
const { engine } = vi.hoisted(() => {
  const never = () => new Promise<never>(() => {})
  const deep = (): unknown => new Proxy(never, { get: (_, key) => (key === "then" ? undefined : deep()) })
  const known: Record<string, unknown> = { changes: () => () => {}, workspaces: new Proxy({ watchStatuses: () => () => {} }, { get: (t, key) => (key in t ? (t as Record<string | symbol, unknown>)[key] : deep()) }) }
  return { engine: new Proxy(known, { get: (t, key) => (typeof key === "string" && key in t ? t[key] : deep()) }) }
})
vi.mock("./engine", () => ({ engine }))

import { App } from "./app"

setLocale("en")
afterEach(cleanup) // a timer of the app left on screen would fire after the test's window is gone

test("the app renders its sidebar and the home screen", () => {
  localStorage.setItem("zorel.firstRunDone", "1") // the guide is over here, so Home opens at once; the engine of this test never answers
  render(<App />)
  expect(screen.getByRole("tree", { name: "Navigation" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Notifications" })).toBeTruthy()
  expect(screen.getByRole("heading", { name: "What are we working on?" })).toBeTruthy()
})

test("while the lists load and the guide is not over, Home is not drawn: it would flash before the guide", () => {
  localStorage.clear()
  render(<App />)
  expect(screen.getByRole("tree", { name: "Navigation" })).toBeTruthy()
  expect(screen.queryByRole("heading", { name: "What are we working on?" })).toBeNull()
})
