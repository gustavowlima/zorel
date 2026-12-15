import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { EmptyState } from "./empty-state.tsx"
import { EMPTY_SCENES, sceneMarkup } from "./empty-scenes.tsx"

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")
const styles = read("../tokens.css") + read("../components.css")

test("the thirteen scenes are all drawn", () => {
  expect(EMPTY_SCENES).toHaveLength(13)
  for (const scene of EMPTY_SCENES) expect(sceneMarkup(scene).length).toBeGreaterThan(150)
})

test("the markup is clean: no holes, no raw colours, every url(#x) has its id", () => {
  for (const scene of EMPTY_SCENES) {
    const markup = sceneMarkup(scene)
    expect(markup).not.toContain("undefined")
    expect(markup).not.toContain("NaN")
    expect(markup).not.toMatch(/(fill|stroke)="#/)
    const ids = new Set([...markup.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))
    for (const [, ref] of markup.matchAll(/url\(#([^)]+)\)/g)) expect(ids.has(ref!)).toBe(true)
  }
})

test("a scene has no ids or filters, so two copies on one page never share one", () => {
  const html = renderToString(createElement(EmptyState, { scene: "offline", title: "a" })) + renderToString(createElement(EmptyState, { scene: "offline", title: "b" }))
  expect(html).not.toContain(' id="')
  expect(html).not.toContain("filter")
  expect(html).not.toContain("undefined")
})

test("a scene is clean: no hexagon background, no animation classes", () => {
  for (const scene of EMPTY_SCENES) {
    expect(sceneMarkup(scene)).not.toContain("<polygon")
    expect(sceneMarkup(scene)).not.toContain("class=")
  }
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
