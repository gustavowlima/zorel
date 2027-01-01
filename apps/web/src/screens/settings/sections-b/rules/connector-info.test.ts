import { expect, test } from "vitest"
import { CATALOG, OWN } from "./connectors"
import { INFO } from "./connector-info"

test("every catalog connector has its page text in both languages, three prompts each, and an https site", () => {
  for (const c of [...CATALOG, ...[...OWN].map((id) => ({ id }))]) {
    const i = INFO[c.id]
    expect(i, c.id).toBeDefined()
    expect(i!.developer, c.id).not.toBe("")
    expect(i!.website, c.id).toMatch(/^https:\/\//)
    for (const lang of ["en", "pt-BR"] as const) {
      expect(i!.description[lang].length, `${c.id} ${lang}`).toBeGreaterThan(10)
      expect(new Set(i!.prompts[lang]).size, `${c.id} ${lang}`).toBe(3)
    }
  }
  expect(Object.keys(INFO).sort()).toEqual([...CATALOG.map((c) => c.id), ...OWN].sort())
})

test("a listing holds no secret: no token-looking value in any text", () => {
  const all = JSON.stringify(INFO)
  expect(all).not.toMatch(/(sk-|ghp_|xox[bp]-|Bearer\s+[A-Za-z0-9]{12,}|api[_-]?key\s*[:=])/i)
})
