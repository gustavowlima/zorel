// The app reaches the shell only through `platform` (spec 036 D10): outside src/platform no file imports `@tauri-apps/*`,
// so the same UI runs in a browser. (Tests may mock the package to exercise the Tauri platform.)
import { expect, test } from "vitest"

const sources = import.meta.glob(["./**/*.{ts,tsx}", "!./platform/**", "!./**/*.test.{ts,tsx}"], { query: "?raw", import: "default", eager: true }) as Record<string, string>

test("no file outside src/platform imports @tauri-apps", () => {
  expect(Object.keys(sources).length).toBeGreaterThan(100)
  expect(Object.entries(sources).filter(([, text]) => text.includes("@tauri-apps")).map(([file]) => file)).toEqual([])
})
