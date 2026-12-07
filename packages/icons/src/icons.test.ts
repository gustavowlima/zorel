import { describe, expect, mock, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { createElement, type ComponentType } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { ICON_NAMES } from "./names.ts"
import { checkSvg } from "../draw/check.ts"
import { EXCEPTIONS } from "../draw/exceptions.ts"
import type { DrawSize } from "../draw/pipeline.ts"

const DIR = new URL("./svg/", import.meta.url).pathname
const files = readdirSync(DIR).filter((f) => f.endsWith(".svg"))
const read = (f: string) => readFileSync(DIR + f, "utf8")
const SIZE: DrawSize = 24
const baseOf = (f: string) => f.replace(/\.svg$/, "")

describe("svg files", () => {
  test("names are kebab-case, one 24 drawing per icon", () => {
    for (const f of files) expect(f).toMatch(/^[a-z][a-z0-9]*(-[a-z0-9]+)*\.svg$/)
    expect(files.filter((f) => /-(16|20)\.svg$/.test(f) && files.includes(f.replace(/-(16|20)\.svg$/, ".svg")))).toEqual([])
  })
  test("registry equals the files", () => {
    expect([...ICON_NAMES] as string[]).toEqual([...new Set(files.map(baseOf))].sort())
  })
  test("standard root, stroke 1.5, currentColor only, no fills, ids, masks, clips, filters or gradients", () => {
    for (const f of files) {
      const s = read(f), n = SIZE
      expect(s).toContain(`viewBox="0 0 ${n} ${n}"`)
      expect(s).toContain('fill="none" stroke="currentColor"')
      expect(s).toContain('stroke-width="1.5"')
      expect(s).not.toMatch(/\sid=|<mask|<clipPath|<filter|Gradient|<pattern|<style|<use|<image|#[0-9a-fA-F]{3,8}\b|rgb\(|url\(|opacity/)
      // the root carries the only fill attribute: no part is solid
      expect([...s.matchAll(/\sfill="([^"]*)"/g)].map((m) => m[1])).toEqual(["none"])
    }
  })
  // the checker of draw/check.ts, run on every shipped file: grid, live area, gaps, folds (ICONS.md, Checks)
  test("every drawing passes the pixel checks of its size", () => {
    const bad: string[] = []
    for (const f of files) {
      const name = baseOf(f), size = SIZE
      const r = checkSvg(read(f), size, EXCEPTIONS[`${name}@${size}`] ?? EXCEPTIONS[name])
      if (!r.ok) bad.push(`${f}: ${r.issues.join("; ")}`)
    }
    expect(bad).toEqual([])
  })
})

describe("components", () => {
  test("web: scales the 24 drawing, hides from assistive tech by default, labels with title", async () => {
    const { ChevronRight, ICONS } = await import("./index.ts")
    const html = renderToStaticMarkup(createElement(ChevronRight, { size: 16, className: "x" }))
    expect(html).toContain('viewBox="0 0 24 24"')
    expect(html).toContain('width="16"')
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('class="x"')
    expect(renderToStaticMarkup(createElement(ICONS.trash, { size: 20, title: "Delete" }))).toMatch(/viewBox="0 0 24 24".*role="img"|role="img".*viewBox="0 0 24 24"/)
    expect(renderToStaticMarkup(createElement(ICONS.trash, { size: 24 }))).toContain('viewBox="0 0 24 24"')
    expect(Object.keys(ICONS).sort()).toEqual([...ICON_NAMES])
  })
  test("web: filled and fill are accepted and ignored; color and extra props pass through", async () => {
    const { Lock } = await import("./index.ts")
    const html = renderToStaticMarkup(createElement(Lock, { filled: true, fill: "red", color: "red", strokeWidth: 3, absoluteStrokeWidth: true, "aria-label": "Locked", "data-open": "x" } as never))
    expect(html).not.toContain("fill:")
    expect(html).toContain('fill="none"')
    expect(html).toContain("color:red")
    expect(html).toContain('stroke-width="1.5"')
    expect(html).toContain('role="img"')
    expect(html).toContain('aria-label="Locked"')
    expect(html).not.toContain("aria-hidden")
    expect(html).toContain('data-open="x"')
  })
  test("native: renders the 24 drawing at the size with the given colour", async () => {
    mock.module("react-native-svg", () => ({
      default: (p: Record<string, unknown>) => createElement("svg", p as never),
      // biome-ignore lint/correctness/noComponentHookFactories: test double
      Path: (p: Record<string, unknown>) => createElement("path", p as never),
      // biome-ignore lint/correctness/noComponentHookFactories: test double
      Circle: (p: Record<string, unknown>) => createElement("circle", p as never)
    }))
    const { Dot, Lock } = (await import("./native.ts")) as unknown as Record<string, ComponentType<{ size?: number; color?: string }>>
    const html = renderToStaticMarkup(createElement(Lock!, { size: 20, color: "#123456" }))
    expect(html).toContain('viewBox="0 0 24 24"')
    expect(html).toContain('width="20"')
    expect(html).toContain('stroke="#123456"')
    expect(renderToStaticMarkup(createElement(Dot!, { size: 24, color: "red" }))).toContain('viewBox="0 0 24 24"')
    // no filled state: the prop changes nothing
    const filled = renderToStaticMarkup(createElement(Lock!, { size: 20, color: "#123456", filled: true } as never))
    expect(filled).toBe(html)
  })
})
