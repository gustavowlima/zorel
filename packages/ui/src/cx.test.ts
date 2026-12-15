import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { cx, TOKEN_THEME } from "./cx.ts"

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8") + readFileSync(new URL("./theme.css", import.meta.url), "utf8")
const names = (prefix: string) => [...new Set([...css.matchAll(new RegExp(`--${prefix}-([a-z0-9-]+):`, "g"))].map((m) => m[1]!))].sort()

test("falsy parts drop out and plain classes stay", () => {
  expect(cx("zr-tag", false, undefined, null, "", "is-on")).toBe("zr-tag is-on")
})

test("a later utility replaces an earlier one that sets the same property", () => {
  expect(cx("px-3 py-1", "px-5")).toBe("py-1 px-5")
})

test("our tokens are told apart: a size and a colour both stay", () => {
  expect(cx("text-body", "text-fg-muted")).toBe("text-body text-fg-muted")
  expect(cx("rounded-card", "rounded-menu")).toBe("rounded-menu")
  expect(cx("bg-canvas", "bg-surface")).toBe("bg-surface")
})

test("TOKEN_THEME lists every token of its namespace", () => {
  for (const key of ["radius", "text", "leading", "shadow", "ease"] as const) expect([...TOKEN_THEME[key]].map(String).sort()).toEqual(names(key))
  for (const name of names("color")) expect([...TOKEN_THEME.color] as string[]).toContain(name)
})
