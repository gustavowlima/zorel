import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8")

test("the accent is the product's blue and the scales are there", () => {
  expect(css).toContain("--color-accent: rgba(47, 106, 214, 1);")
  expect(css).toContain("--text-body: 14px;")
  expect(css).toContain("--radius-card: 16px;")
})

test("every palette entry is a variable", () => {
  expect(css.match(/--color-/g)?.length).toBeGreaterThanOrEqual(60)
})
