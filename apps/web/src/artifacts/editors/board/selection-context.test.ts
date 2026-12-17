import { applyOps, emptyBoard } from "@zorel/board-core"
import type { ArtifactMeta } from "@zorel/client"
import { expect, test } from "vitest"
import { selectionContext } from "./selection-context"

const artifact = { id: "a1", currentVersion: 4 } as ArtifactMeta
const board = (() => {
  const r = applyOps(emptyBoard(), [{ op: "add", type: "note", text: "Login social" }, { op: "add", type: "note", text: "Exportar PDF" }], (() => { let i = 0; return () => `id${++i}` })())
  if (!r.ok) throw new Error("ops")
  return r.board
})()

test("one element: its type and text, and the alias the agent reads", () => {
  const ctx = selectionContext(artifact, board, ["id1"])!
  expect(ctx).toMatchObject({ artifactId: "a1", kind: "board", version: 4, target: "n1", excerpt: "Login social" })
  expect(ctx.label).toContain("Login social")
})

test("several: a count, every alias, every text", () => {
  const ctx = selectionContext(artifact, board, ["id1", "id2"])!
  expect(ctx.target).toBe("n1 n2")
  expect(ctx.excerpt).toBe("Login social\nExportar PDF")
})

test("nothing selected sends nothing", () => expect(selectionContext(artifact, board, [])).toBeNull())
