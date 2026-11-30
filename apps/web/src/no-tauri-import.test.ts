// The shared UI reaches the shell only through `platform` (spec 036 D10): no file in this package mentions `@tauri-apps`
// (apps/desktop owns the one that does), so the same UI runs in a browser.
import { expect, test } from "vitest"

const sources = import.meta.glob(["./**/*.{ts,tsx}", "!./no-tauri-import.test.ts"], { query: "?raw", import: "default", eager: true }) as Record<string, string>

test("no file in packages/app mentions @tauri-apps", () => {
  expect(Object.keys(sources).length).toBeGreaterThan(100)
  expect(Object.entries(sources).filter(([, text]) => text.includes("@tauri-apps")).map(([file]) => file)).toEqual([])
})
