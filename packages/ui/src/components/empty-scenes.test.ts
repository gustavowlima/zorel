import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { EmptyState } from "./empty-state"
import { EMPTY_SCENES, sceneMarkup } from "./empty-scenes"

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")
const styles = read("../tokens.css") + read("../components.css")

test("the thirteen scenes are all drawn", () => {
  expect(EMPTY_SCENES).toHaveLength(13)
  for (const scene of EMPTY_SCENES) expect(sceneMarkup(scene).length).toBeGreaterThan(150)
})

test("every scene uses static, token-coloured, self-contained markup", () => {
  for (const scene of EMPTY_SCENES) {
    const markup = sceneMarkup(scene)
    expect(markup).not.toMatch(/undefined|NaN|Infinity/)
    expect(markup).not.toMatch(/(?:fill|stroke)="(?!none"|var\(--color-[\w-]+\)")/)
    expect(markup).not.toMatch(/\bid\s*=|url\s*\(|\bhref\s*=|<image\b|<script\b|\son\w+\s*=/i)
  }
})

test("a scene has no ids or filters, so two copies on one page never share one", () => {
  const html = renderToString(createElement(EmptyState, { scene: "offline", title: "a" })) + renderToString(createElement(EmptyState, { scene: "offline", title: "b" }))
  expect(html).not.toContain(' id="')
  expect(html).not.toContain("filter")
  expect(html).not.toContain("undefined")
})

test("the scenes stay still and contain no embedded text", () => {
  for (const scene of EMPTY_SCENES) {
    expect(sceneMarkup(scene)).not.toMatch(/<(?:animate\w*|set|style|text|foreignObject)\b|\b(?:class|style)=/i)
  }
})

test("each scene has distinct artwork", () => {
  expect(new Set(EMPTY_SCENES.map(sceneMarkup)).size).toBe(EMPTY_SCENES.length)
})

test("the markup is built once per scene", () => {
  expect(sceneMarkup("chat")).toBe(sceneMarkup("chat"))
})

test("every variable a scene uses is defined in the stylesheets", () => {
  const defined = new Set([...styles.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]))
  const used = new Set(EMPTY_SCENES.flatMap((scene) => [...sceneMarkup(scene).matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1])))
  expect(used.size).toBeGreaterThan(5)
  for (const name of used) expect(defined.has(name)).toBe(true)
})
