import { expect, test } from "bun:test"

// state.ts reads the browser (theme, storage) when it loads: just enough of one for the routes.
const g = globalThis as Record<string, unknown>
g.matchMedia ??= () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })
g.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} }
const { hrefOf, parseRoute } = await import("./state.ts")

test("Memory, Pages and Skills routes round-trip", () => {
  for (const hash of ["#/routine/r1/flow", "#/routine/r1/run/x9", "#/memory", "#/memory/review", "#/memory/agent%3Aa1", "#/pages", "#/pages/p1", "#/skills", "#/skills/s1", "#/skills/file/%2Fhome%2Fme%2Fskill"]) expect(hrefOf(parseRoute(hash))).toBe(hash)
})
