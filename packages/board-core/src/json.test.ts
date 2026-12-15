import { expect, test } from "bun:test"
import { BoardFormatError, emptyBoard, parseBoard, serialize, toSvg } from "./index.ts"
import { demo } from "./test-helpers.ts"

test("round trip is byte-stable", () => {
  const s = serialize(demo())
  const p = parseBoard(s)
  expect(p.readOnly).toBe(false)
  expect(serialize(p.board)).toBe(s)
})

test("key order does not change the bytes", () => {
  const b = demo()
  const shuffled = { ...b, elements: b.elements.map((e) => Object.fromEntries(Object.entries(e).reverse()) as typeof e) }
  expect(serialize(shuffled)).toBe(serialize(b))
})

test("a newer version opens read-only with a notice", () => {
  const p = parseBoard({ format: "zorel-board", version: 99, background: "default", elements: [] })
  expect(p.readOnly).toBe(true)
  expect(p.notice).toContain("v99")
})

test("garbage is refused", () => {
  for (const bad of ["{", "{}", { format: "zorel-board", version: 0, elements: [] }, { format: "zorel-board", version: 1, elements: [{ id: 1 }] }])
    expect(() => parseBoard(bad)).toThrow(BoardFormatError)
})

test("svg is deterministic and escapes text", () => {
  const b = demo()
  b.elements[2]!.text = "<b>&"
  const svg = toSvg(b)
  expect(svg).toBe(toSvg(b))
  expect(svg).toContain("&lt;b&gt;&amp;")
  expect(svg.startsWith("<svg")).toBe(true)
  expect(toSvg(emptyBoard())).toContain("<svg")
})

test("svg writes a note's author line", () => {
  const b = demo()
  const note = b.elements.find((e) => e.type === "note")!
  note.author = "Rita <3"
  expect(toSvg(b)).toContain(">Rita &lt;3</text>")
})
