import { expect, test } from "bun:test"
import { MAX_W, MIN_W, clampWidth, render } from "./render.ts"
import { boardBytes, docBytes } from "./test-fixtures.ts"

const base = { title: "T <1>", w: 480 }

test("a board draws whole, or one frame with what is in it; a frame that is not there is not found", () => {
  const whole = render({ ...base, kind: "board", bytes: boardBytes() })!
  expect(whole.svg).toStartWith("<svg")
  expect(whole.svg).toContain("Social login")
  expect(whole.svg).toContain("Live board")
  expect(whole.w).toBe(480)
  expect(whole.svg).toContain(`width="480" height="${whole.h}"`)
  const frame = render({ ...base, kind: "board", bytes: boardBytes(), target: { kind: "frame", id: "e1" } })!
  expect(frame.svg).toContain("Social login")
  expect(frame.svg).not.toContain("Live board")
  expect(render({ ...base, kind: "board", bytes: boardBytes(), target: { kind: "frame", id: "zz" } })).toBeUndefined()
  expect(render({ ...base, kind: "board", bytes: boardBytes(), target: { kind: "page", id: "e1" } })).toBeUndefined()
  // a note is not a frame
  expect(render({ ...base, kind: "board", bytes: boardBytes(), target: { kind: "frame", id: "e3" } })).toBeUndefined()
})

test("a board never saved is an empty picture; one that cannot be read is a card, or has no parts", () => {
  expect(render({ ...base, kind: "board", bytes: new Uint8Array() })!.svg).toStartWith("<svg")
  const bad = new TextEncoder().encode("not json")
  expect(render({ ...base, kind: "board", bytes: bad })!.svg).toContain("BOARD")
  expect(render({ ...base, kind: "board", bytes: bad, target: { kind: "frame", id: "e1" } })).toBeUndefined()
  expect(render({ ...base, kind: "board", bytes: null })!.svg).toContain("BOARD")
  expect(render({ ...base, kind: "board", bytes: null, target: { kind: "frame", id: "e1" } })).toBeUndefined()
})

test("a section on a page with the same section id as another page: pageId/sectionId picks the page, a bare id the first", () => {
  const json = JSON.stringify({ format: "zorel-doc", version: 1, pages: [{ id: "pa", title: "A", markdown: "# One\n\nfrom a\n" }, { id: "pb", title: "B", markdown: "# One\n\nfrom b\n" }] })
  const bytes = new TextEncoder().encode(json)
  const svg = (id: string) => render({ ...base, kind: "document", bytes, target: { kind: "section", id } })?.svg
  expect(svg("pb/s1")).toContain("from b")
  expect(svg("pb/s1")).not.toContain("from a")
  expect(svg("pa/s1")).toContain("from a")
  expect(svg("s1")).toContain("from a")
  expect(svg("pc/s1")).toBeUndefined()
  expect(svg("pb/s9")).toBeUndefined()
})

test("a document draws a page, a section or a block as text", () => {
  const whole = render({ ...base, kind: "document", bytes: docBytes() })!
  expect(whole.svg).toContain("Goals")
  expect(whole.svg).toContain("intro line")
  const section = render({ ...base, kind: "document", bytes: docBytes(), target: { kind: "section", id: "s1" } })!
  expect(section.svg).toContain("first goal")
  expect(section.svg).toContain("more text")
  expect(section.svg).not.toContain("later")
  expect(render({ ...base, kind: "document", bytes: docBytes(), target: { kind: "page", id: "p1" } })!.svg).toContain("later")
  expect(render({ ...base, kind: "document", bytes: docBytes(), target: { kind: "page", id: "nope" } })).toBeUndefined()
  expect(render({ ...base, kind: "document", bytes: docBytes(), target: { kind: "section", id: "s9" } })).toBeUndefined()
  expect(render({ ...base, kind: "document", bytes: new Uint8Array() })!.svg).toStartWith("<svg")
})

test("every other kind is a titled card (escaped); a card has no parts", () => {
  const card = render({ ...base, kind: "sheet", bytes: null })!
  expect(card.svg).toContain("SHEET")
  expect(card.svg).toContain("T &lt;1&gt;")
  expect(card.h).toBe(240)
  expect(render({ ...base, kind: "sheet", bytes: null, target: { kind: "page", id: "x" } })).toBeUndefined()
  expect(render({ ...base, kind: "table", bytes: new Uint8Array([123]) })!.svg).toContain("TABLE") // a table is a card for now
  expect(render({ ...base, kind: "file", bytes: null, title: "x".repeat(300) })!.svg).toContain("…")
})

test("the same input gives the same bytes; a different width a different picture", () => {
  const a = render({ ...base, kind: "board", bytes: boardBytes() })!.svg
  expect(render({ ...base, kind: "board", bytes: boardBytes() })!.svg).toBe(a)
  expect(render({ ...base, kind: "board", bytes: boardBytes(), w: 240 })!.svg).not.toBe(a)
  const d = render({ ...base, kind: "document", bytes: docBytes() })!.svg
  expect(render({ ...base, kind: "document", bytes: docBytes() })!.svg).toBe(d)
})

test("the width is clamped to 96..1200 and falls back to 480 when it is not a number", () => {
  expect([clampWidth(1), clampWidth(5000), clampWidth(300.4), clampWidth(Number.NaN)]).toEqual([MIN_W, MAX_W, 300, 480])
})
