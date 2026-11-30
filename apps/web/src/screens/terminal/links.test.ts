import { expect, test } from "vitest"
import { findLinks } from "./links"

test("a url is a link without the punctuation after it", () => {
  const [link] = findLinks("ready on http://localhost:5173/, open it")
  expect(link?.target).toEqual({ kind: "url", url: "http://localhost:5173/" })
})

test("a printed path opens without its line and column", () => {
  const line = "error in src/a.ts:12:4 and ./x.md:3 and /abs/file.json"
  expect(findLinks(line).map((l) => l.target)).toEqual([
    { kind: "file", path: "src/a.ts" },
    { kind: "file", path: "./x.md" },
    { kind: "file", path: "/abs/file.json" }
  ])
  expect(line.slice(findLinks(line)[0]!.start, findLinks(line)[0]!.end)).toBe("src/a.ts:12:4")
})

test("a path inside a url is not a second link, and plain words are not paths", () => {
  expect(findLinks("see https://example.com/a/b.html now")).toHaveLength(1)
  expect(findLinks("nothing to open here")).toEqual([])
})
