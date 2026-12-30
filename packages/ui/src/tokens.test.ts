import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8")

test("the accent is the product's blue and the scales are there", () => {
  expect(css).toContain("--color-accent: rgba(39, 103, 217, 1);")
  expect(css).toContain("--text-body: 15px;")
  expect(css).toContain("--radius-card: 16px;")
})

test("every palette entry is a variable", () => {
  expect(css.match(/--color-/g)?.length).toBeGreaterThanOrEqual(60)
})
