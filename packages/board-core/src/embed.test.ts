import { expect, test } from "bun:test"
import type { ArtifactRef } from "@zorel/contracts/refs"
import { applyOps, emptyBoard, outline, parseBoard, serialize, toSvg } from "./index.ts"
import { readBoard, writeBoard } from "./yjs.ts"
import * as Y from "yjs"
import { run } from "./test-helpers.ts"

const ref: ArtifactRef = { artifact: "doc1", target: { kind: "page", id: "p1" }, mode: "card" }
const withEmbed = () => run(emptyBoard(), [{ op: "add", type: "note", text: "a" }, { op: "embed", ref }])

test("embed op adds a movable, groupable element with the ref and an alias e1", () => {
  const b = withEmbed()
  const e = b.elements[1]!
  expect(e).toMatchObject({ type: "embed", ref, w: 320, h: 240, text: "" })
  const g = run(b, [{ op: "move", id: "e1", at: { place: "below", target: "n1" } }, { op: "lock", ids: ["e1"], mode: "all" }])
  expect(g.elements[1]!.locked).toBe("all")
})

test("embed op refuses a malformed ref", () => {
  const r = applyOps(emptyBoard(), [{ op: "embed", ref: { artifact: "", mode: "card" } }])
  expect(r.ok).toBe(false)
})

test("json round trip keeps the ref and is byte-stable; a bad ref reads as none", () => {
  const s = serialize(withEmbed())
  expect(s).toContain('"ref":{"artifact":"doc1","target":{"kind":"page","id":"p1"},"mode":"card"}')
  expect(serialize(parseBoard(s).board)).toBe(s)
  const raw = JSON.parse(s)
  raw.elements[1].ref = { artifact: 3 }
  expect(parseBoard(raw).board.elements[1]!.ref).toBeUndefined()
})

test("yjs round trip keeps the ref", () => {
  const doc = new Y.Doc()
  writeBoard(doc, emptyBoard(), withEmbed())
  expect(readBoard(doc).elements[1]!.ref).toEqual(ref)
})

test("svg draws a plain titled card, never what it points at", () => {
  const svg = toSvg(withEmbed())
  expect(svg).toContain("Embedded page")
  expect(svg).toBe(toSvg(withEmbed()))
})

test("outline lists an embed with the title the caller resolved", () => {
  const b = withEmbed()
  const id = b.elements[1]!.id
  expect(outline(b, { embeds: new Map([[id, "Plan (document) [ok]"]]) })).toContain("e1 embed -> Plan (document) [ok]")
  expect(outline(b)).toContain("e1 embed -> (not resolved)")
})
