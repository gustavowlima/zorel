import { expect, test } from "bun:test"
import type { ArtifactMeta } from "@zorel/contracts/artifacts"
import { artifactGroups, docLines, rowsOfExcerpt, shownDrawing, tableOfExcerpt, tableRows, viewerOf } from "./artifacts-view"
import { ARTIFACT_KINDS } from "@zorel/contracts/artifacts"

const at = (iso: string) => new Date(iso).getTime()
const meta = (id: string, updatedAt: number, trashedAt: number | null = null) => ({ id, updatedAt, trashedAt }) as unknown as ArtifactMeta

test("groups by day, newest first, trashed and empty groups left out", () => {
  const now = at("2026-12-06T15:00:00")
  const groups = artifactGroups([meta("old", at("2026-10-01T10:00:00")), meta("a", at("2026-12-06T09:00:00")), meta("b", at("2026-12-06T12:00:00")), meta("gone", now, now), meta("w", at("2026-12-02T10:00:00"))], now)
  expect(groups.map((g) => [g.key, g.items.map((i) => i.id)])).toEqual([["today", ["b", "a"]], ["week", ["w"]], ["older", ["old"]]])
})

test("every kind has a viewer", () => {
  for (const k of ARTIFACT_KINDS) expect(viewerOf({ kind: k, title: "x" })).toBeDefined()
})

test("a file opens by its name, and one the phone can't show says so", () => {
  expect(["notes.md", "page.html", "report.pdf", "logo.svg", "main.ts", "film.mp4", "book.xlsx"].map((title) => viewerOf({ kind: "file", title }))).toEqual(["markdown", "html", "pdf", "drawing", "text", "computer", "computer"])
})

test("a broken table shows nothing instead of failing", () => {
  expect(tableRows("nope")).toBeNull()
})


test("a card's preview reads the excerpt the server keeps, and nothing else draws", () => {
  expect(docLines("# Plan\n\nFirst **line**\n\n- one\n- two")).toEqual([{ text: "Plan", head: true }, { text: "First line", head: false }, { text: "• one", head: false }, { text: "• two", head: false }])
  expect(rowsOfExcerpt('[["Item",2]]')).toEqual([["Item", "2"]])
  expect(rowsOfExcerpt("nope")).toEqual([])
  expect(tableOfExcerpt('{"cols":[{"n":"Done","k":"checkbox"},{"n":"Stage","k":"select"}],"rows":[[true,["Open","blue"]]]}')).toEqual({ head: ["Done", "Stage"], rows: [["✓", "Open"]] })
  expect(tableOfExcerpt("{}")).toBeNull()
  expect(shownDrawing('<svg viewBox="0 0 1 1"><rect width="1" height="1"/></svg>')).toBe(false)
  expect(shownDrawing('<svg viewBox="0 0 1 1"><rect width="1"/><path d="M0 0"/></svg>')).toBe(true)
})
