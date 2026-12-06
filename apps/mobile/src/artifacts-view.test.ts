import { expect, test } from "bun:test"
import type { ArtifactMeta } from "@zorel/contracts/artifacts"
import { artifactGroups, VIEWER_OF } from "./artifacts-view.ts"
import { ARTIFACT_KINDS } from "@zorel/contracts/artifacts"

const at = (iso: string) => new Date(iso).getTime()
const meta = (id: string, updatedAt: number, trashedAt: number | null = null) => ({ id, updatedAt, trashedAt }) as unknown as ArtifactMeta

test("groups by day, newest first, trashed and empty groups left out", () => {
  const now = at("2026-12-06T15:00:00")
  const groups = artifactGroups([meta("old", at("2026-10-01T10:00:00")), meta("a", at("2026-12-06T09:00:00")), meta("b", at("2026-12-06T12:00:00")), meta("gone", now, now), meta("w", at("2026-12-02T10:00:00"))], now)
  expect(groups.map((g) => [g.key, g.items.map((i) => i.id)])).toEqual([["today", ["b", "a"]], ["week", ["w"]], ["older", ["old"]]])
})

test("every kind has a viewer", () => {
  for (const k of ARTIFACT_KINDS) expect(VIEWER_OF[k]).toBeDefined()
})

