// Screens take the contract's types from `@zorel/client`; only the client package talks to `@zorel/contracts`.
import { expect, test } from "vitest"

const sources = import.meta.glob(["./**/*.{ts,tsx}", "../shell/**/*.{ts,tsx}", "!./no-contracts-import.test.ts"], { query: "?raw", import: "default", eager: true }) as Record<string, string>

test("no screen or shell file imports @zorel/contracts", () => {
  expect(Object.keys(sources).length).toBeGreaterThan(50)
  expect(Object.entries(sources).filter(([, text]) => text.includes("@zorel/contracts")).map(([file]) => file)).toEqual([])
})
