import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { generate } from "../scripts/tokens.ts"

const rust = readFileSync(new URL("../../../apps/desktop/src/theme/tokens.rs", import.meta.url), "utf8")
const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8")

test("tokens.css is what the desktop's tokens.rs generates (run `bun run tokens`)", () => {
  expect(css).toBe(generate(rust))
})

test("the accent is the desktop's blue and the scales carry over", () => {
  expect(css).toContain("--color-accent: rgba(10, 132, 255, 1);")
  expect(css).toContain("--text-body: 14px;")
  expect(css).toContain("--radius-card: 20px;")
})

test("every palette entry becomes a variable", () => {
  expect(css.match(/--color-/g)?.length).toBeGreaterThanOrEqual(60)
})
