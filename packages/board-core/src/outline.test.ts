import { expect, test } from "bun:test"
import { emptyBoard, outline } from "./index.ts"
import { demo, run } from "./test-helpers.ts"

test("outline snapshot", () => {
  expect(outline(demo(), { title: "Roadmap", version: 12 })).toMatchInlineSnapshot(`
"board "Roadmap" v12 · 6 elements · frames 2
[f1 "Ideias" 2 items]  n1 note(yellow) "Login social"  n2 note(yellow) "Exportar PDF"
[f2 "Fazendo" 1 items]  n3 note(yellow) "Quadro ao vivo"
arrows: a1: n1 -> n3 elbow "depende""
`)
})

test("free elements are placed relative to a frame, and filters narrow", () => {
  const b = run(demo(), [{ op: "add", type: "text", text: "solto" }, { op: "move", id: "t1", at: { place: "near", target: "f2" } }])
  const o = outline(b)
  expect(o).toContain('free: t1 text "solto" (')
  expect(outline(b, { frame: "f2" })).not.toContain("n2")
  expect(outline(b, { text: "PDF" })).toContain("n2")
  expect(outline(b, { text: "PDF" })).not.toContain("n1")
  expect(outline(b, { kind: "text" })).not.toContain("n2")
})

test("cap says how many are hidden", () => {
  expect(outline(demo(), { limit: 1 })).toContain("more, ask for")
})

test("an empty board", () => {
  expect(outline(emptyBoard(), { title: "x" })).toBe('board "x" · 0 elements · frames 0')
})
