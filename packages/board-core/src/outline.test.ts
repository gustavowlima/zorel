import { expect, test } from "bun:test"
import { elementText, emptyBoard, outline, overview } from "./index"
import { demo, run } from "./test-helpers"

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

test("a long text says how much was cut, and its alias reads it whole", () => {
  const rule = `First line\n${"the limit is 200 per person. ".repeat(20).trim()}`
  const b = run(emptyBoard(), [{ op: "add", type: "note", text: "short" }, { op: "add", type: "note", text: rule }])
  expect(outline(b)).toContain(`…" +${rule.length - 400} chars`)
  expect(outline(b, { textMax: 1000 })).not.toContain("chars")
  expect(elementText(b, "n2")).toBe(`n2 note(yellow)\n${rule}`)
  expect(elementText(b, "n9")).toBeUndefined()
})

test("an arrow with a loose end shows where it stops", () => {
  const b = demo()
  const loose = { ...b, elements: b.elements.map((e) => (e.type === "arrow" ? { ...e, to: { x: 904, y: 120 } } : e)) }
  expect(outline(loose)).toContain('a1: n1 -> (900,120) elbow "depende"')
})

test("the map of a big board: its frames, how many items each has and how they are linked", () => {
  const b = run(demo(), [{ op: "add", type: "text", text: "loose" }, { op: "connect", from: "n1", to: "n2" }])
  expect(overview(b)).toBe(`board map · 8 elements · too many to list at once
[f1 "Ideias" 2 items]
[f2 "Fazendo" 1 items]
free: 1 items outside frames
arrows between frames: f1 -> f2 (1)
Read one part at a time: frame (f1), text or kind.`)
})
