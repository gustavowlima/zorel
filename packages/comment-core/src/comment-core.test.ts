import { expect, test } from "bun:test"
import * as Y from "yjs"
import { ANCHORS, anchorKey, anchorLabel, checkBody, filterThreads, markOrphans, mentionsOf, nextStatus, orderThreads, plainBody, validateAnchor, type Anchor, type Thread } from "./index.ts"

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const range = () => {
  const doc = new Y.Doc()
  const text = doc.getText("t")
  text.insert(0, "hello world")
  const at = (i: number) => b64(Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text, i)))
  return { start: at(0), end: at(5) }
}

test("a document anchor takes a real relative-position range or a block id, and nothing invented", () => {
  const r = range()
  expect(validateAnchor("document", { kind: "document", v: 1, range: r, quote: "  hello\n world " }).ok).toBe(true)
  const ok = validateAnchor("document", { kind: "document", v: 1, range: r, quote: "a\n  b" })
  expect(ok.ok && ok.anchor.quote).toBe("a b")
  expect(validateAnchor("document", { kind: "document", v: 1, block: "blk_1" }).ok).toBe(true)
  for (const bad of [{ kind: "document", v: 1 }, { kind: "document", v: 1, block: "x", range: r }, { kind: "document", v: 1, range: { start: "AAAA", end: r.end } }, { kind: "document", v: 1, range: { start: "!!!!", end: r.end } }, { kind: "document", v: 1, block: "<script>" }] as Anchor[]) {
    expect(validateAnchor("document", bad)).toMatchObject({ ok: false, code: "anchor_invalid" })
  }
})

test("a board anchor needs one target, tolerates ids that may be gone, refuses a point outside the board", () => {
  expect(validateAnchor("board", { kind: "board", v: 1, element: "e1" }).ok).toBe(true)
  expect(validateAnchor("board", { kind: "board", v: 1, point: { x: 10, y: -4 } }).ok).toBe(true)
  expect(validateAnchor("board", { kind: "board", v: 1, frame: "f1", point: { x: 1, y: 2 } }).ok).toBe(true)
  for (const bad of [{ kind: "board", v: 1 }, { kind: "board", v: 1, element: "a", frame: "b" }, { kind: "board", v: 1, point: { x: 1e9, y: 0 } }, { kind: "board", v: 1, element: "a b" }] as Anchor[]) {
    expect(validateAnchor("board", bad)).toMatchObject({ ok: false, code: "anchor_invalid" })
  }
})

test("a sheet anchor is a cell or a range of ids, a table anchor a record with an optional field", () => {
  expect(validateAnchor("sheet", { kind: "sheet", v: 1, tab: "t", row: "r", col: "c" }).ok).toBe(true)
  expect(validateAnchor("sheet", { kind: "sheet", v: 1, tab: "t", row: "r", col: "c", rowEnd: "r2", colEnd: "c2", quote: "  a  b " })).toMatchObject({ ok: true, anchor: { rowEnd: "r2", colEnd: "c2", quote: "a b" } })
  for (const bad of [{ kind: "sheet", v: 1, tab: "t", row: "r", col: "c", rowEnd: "r2" }, { kind: "sheet", v: 1, tab: "t", row: "<r>", col: "c" }] as Anchor[]) {
    expect(validateAnchor("sheet", bad)).toMatchObject({ ok: false, code: "anchor_invalid" })
  }
  expect(validateAnchor("table", { kind: "table", v: 1, record: "r", field: "f" }).ok).toBe(true)
  expect(validateAnchor("table", { kind: "table", v: 1, record: "r s" })).toMatchObject({ ok: false, code: "anchor_invalid" })
  expect(anchorKey({ kind: "sheet", v: 1, tab: "t", row: "r", col: "c" })).toBe("sheet/cell:t:r:c")
  expect(anchorKey({ kind: "table", v: 1, record: "r", field: "f" })).toBe("table/record:r:f")
  expect(validateAnchor("board", { kind: "document", v: 1, block: "b" })).toMatchObject({ ok: false, code: "anchor_invalid" })
  expect(validateAnchor("image", { kind: "board", v: 1, element: "e" })).toMatchObject({ ok: false, code: "anchor_unsupported" })
  expect(validateAnchor("constructor", { kind: "board", v: 1, element: "e" })).toMatchObject({ ok: false, code: "anchor_unsupported" })
})

test("label and key say where an anchor points", () => {
  expect(anchorLabel({ kind: "board", v: 1, element: "e1", quote: "Launch" })).toBe('"Launch"')
  expect(anchorLabel({ kind: "board", v: 1, frame: "f1" })).toBe("frame f1")
  expect(anchorKey({ kind: "board", v: 1, element: "e1" })).toBe("board/element:e1")
  expect(Object.keys(ANCHORS).sort()).toEqual(["board", "document", "sheet", "table"])
})

test("body: plain text, trimmed, at most 4000 characters, mention tokens read in order without repeats", () => {
  expect(checkBody("  hi @[person:u1] and @[agent:a-2] and @[person:u1]  ")).toMatchObject({ ok: true, body: "hi @[person:u1] and @[agent:a-2] and @[person:u1]", mentions: [{ kind: "person", id: "u1" }, { kind: "agent", id: "a-2" }] })
  expect(checkBody("x".repeat(4000)).ok).toBe(true)
  for (const bad of ["", "   ", "x".repeat(4001), "a\u0000b", 5, undefined]) expect(checkBody(bad)).toMatchObject({ ok: false, code: "body_invalid" })
  expect(checkBody(Array.from({ length: 21 }, (_, i) => `@[person:p${i}]`).join(" ")).ok).toBe(false)
  expect(checkBody("line one\n\tline two").ok).toBe(true)
  expect(mentionsOf("@[team:x] @person:u1 @[person:]")).toEqual([])
})

test("plainBody swaps the tokens for names", () => {
  expect(plainBody("hi @[person:u1] @[agent:a1]", (r) => (r.id === "u1" ? "Ana" : undefined))).toBe("hi @Ana @a1")
})

test("status machine: a reply reopens, resolve and reopen are idempotent", () => {
  expect(nextStatus("resolved", "reply")).toBe("open")
  expect(nextStatus("open", "reply")).toBe("open")
  expect(nextStatus("open", "resolve")).toBe("resolved")
  expect(nextStatus("resolved", "resolve")).toBe("resolved")
  expect(nextStatus("resolved", "reopen")).toBe("open")
  expect(nextStatus("open", "reopen")).toBe("open")
})

const t = (id: string, status: "open" | "resolved", lastAt: number, createdAt = lastAt): Thread => ({ id, artifact: "a", anchor: { kind: "board", v: 1, element: id }, author: { kind: "person", id: "u1" }, status, orphaned: false, createdAt, lastAt, rev: 1, count: 1, comments: [{ id: `c-${id}`, thread: id, author: { kind: "agent", id: "g1" }, body: "x", createdAt, mentions: [] }] })

test("order: open first, then newest activity; by creation; by position with unranked last", () => {
  const all = [t("a", "resolved", 50), t("b", "open", 10), t("c", "open", 30)]
  expect(orderThreads(all).map((x) => x.id)).toEqual(["c", "b", "a"])
  expect(orderThreads([t("a", "open", 5, 1), t("b", "open", 9, 0)], "created").map((x) => x.id)).toEqual(["b", "a"])
  const rank = new Map([["b", 1], ["c", 0]])
  expect(orderThreads(all, "position", (a) => rank.get((a as { element: string }).element)).map((x) => x.id)).toEqual(["c", "b", "a"])
  expect(orderThreads([t("x", "open", 1), t("y", "open", 1)]).map((p) => p.id)).toEqual(["x", "y"]) // ties are stable by id
})

test("filter by status, by who took part, by place", () => {
  const all = [t("a", "resolved", 1), t("b", "open", 2)]
  expect(filterThreads(all, { status: "open" }).map((x) => x.id)).toEqual(["b"])
  expect(filterThreads(all, { mine: { kind: "agent", id: "g1" } })).toHaveLength(2)
  expect(filterThreads(all, { mine: { kind: "person", id: "zz" } })).toHaveLength(0)
  expect(filterThreads(all, { anchorKey: "board/element:b" }, (x) => anchorKey(x.anchor)).map((x) => x.id)).toEqual(["b"])
})

test("orphans: marked when the target is gone, restored when it is back, kept when unknown", () => {
  const a = t("a", "open", 1)
  const gone = markOrphans([a], () => false)
  expect(gone[0]!.orphaned).toBe(true)
  expect(markOrphans(gone, () => true)[0]!.orphaned).toBe(false)
  expect(markOrphans(gone, () => undefined)[0]).toBe(gone[0]!)
  expect(markOrphans([a], () => true)[0]).toBe(a)
})
