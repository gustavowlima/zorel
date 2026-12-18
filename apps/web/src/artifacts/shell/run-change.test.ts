import type { ArtifactVersion } from "@zorel/client"
import { expect, test } from "vitest"
import { runChange } from "./run-change"

const v = (n: number, o: Partial<ArtifactVersion> = {}): ArtifactVersion => ({ n, name: null, contentType: "text/markdown", size: 1, sha256: `h${n}`, authorType: "person", authorId: "ana", runId: null, createdAt: n, ...o })
const agent = (n: number, runId: string, o: Partial<ArtifactVersion> = {}) => v(n, { authorType: "agent", authorId: "zed", runId, ...o })

test("a run that changed the document offers undo back to its start version", () => {
  expect(runChange([v(1), v(2), agent(3, "r1", { sha256: "same" }), agent(4, "r1")])).toEqual({ count: 1, startVersion: 3 })
})
test("nothing shows while the run has not changed anything, or after a person edited", () => {
  expect(runChange([v(1), agent(2, "r1", { sha256: "x" }), agent(3, "r1", { sha256: "x" })])).toBeNull()
  expect(runChange([v(1), agent(2, "r1"), agent(3, "r1"), v(4)])).toBeNull()
  expect(runChange([])).toBeNull()
})
