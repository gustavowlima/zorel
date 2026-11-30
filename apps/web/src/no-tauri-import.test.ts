// The UI reaches the shell only through `platform` (spec 036 D10): exactly one file, platform/tauri.ts, mentions
// `@tauri-apps`, and the entry loads it with a dynamic import so a browser never downloads it.
import { expect, test } from "vitest"

const sources = import.meta.glob(["./**/*.{ts,tsx}", "!./no-tauri-import.test.ts"], { query: "?raw", import: "default", eager: true }) as Record<string, string>

test("only platform/tauri.ts mentions @tauri-apps", () => {
  expect(Object.keys(sources).length).toBeGreaterThan(100)
  expect(Object.entries(sources).filter(([, text]) => text.includes("@tauri-apps")).map(([file]) => file)).toEqual(["./platform/tauri.ts"])
})
