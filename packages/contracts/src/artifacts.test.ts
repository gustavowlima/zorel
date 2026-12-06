import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import { Api } from "./api.ts"
import { ArtifactNotFound, ArtifactsGroup, ArtifactShare, isEditableKind, KIND_OPS, NewArtifact, SelectionContext } from "./artifacts.ts"
import { DocOp } from "./doc.ts"
import { Awareness } from "./live.ts"
import { ListChanged } from "./events.ts"

const ok = (schema: Schema.Top, value: unknown) => Schema.is(schema as Schema.Schema<unknown>)(value)

describe("artifacts contracts", () => {
  test("editable kinds are the ones with ops", () => {
    for (const kind of ["document", "sheet", "board"]) expect(isEditableKind(kind) && kind in KIND_OPS).toBe(true)
    expect(isEditableKind("image")).toBe(false)
  })
  test("an agent cannot create a non-editable kind or an empty title", () => {
    expect(ok(NewArtifact, { kind: "document", title: "Plano" })).toBe(true)
    expect(ok(NewArtifact, { kind: "pdf", title: "Plano" })).toBe(false)
    expect(ok(NewArtifact, { kind: "document", title: " " })).toBe(false)
  })
  test("share levels: rows may not be 'none'", () => {
    expect(ok(ArtifactShare, { workspace: "none", agents: "view", rows: [{ subject: "person", id: "a", level: "edit" }] })).toBe(true)
    expect(ok(ArtifactShare, { workspace: "none", agents: "view", rows: [{ subject: "person", id: "a", level: "none" }] })).toBe(false)
  })
  test("ops and awareness validate", () => {
    expect(ok(DocOp, { op: "append", markdown: "x" })).toBe(true)
    expect(ok(DocOp, { op: "replace_text", find: "", replace: "y" })).toBe(false)
    expect(ok(Awareness, { kind: "agent", id: "a", name: "Zé", hue: 200 })).toBe(true)
    expect(ok(Awareness, { kind: "bot", id: "a", name: "Zé", hue: 200 })).toBe(false)
    expect(ok(SelectionContext, { artifactId: "a", kind: "sheet", version: 3, label: "B2:D9" })).toBe(true)
  })
  test("errors carry the code as their tag", () => {
    expect(new ArtifactNotFound()._tag).toBe("artifact.not_found")
  })
  test("the group is part of the Api and ListChanged knows artifacts", () => {
    expect(Object.keys(ArtifactsGroup.endpoints)).toContain("setShare")
    expect(Object.keys(Api.groups)).toContain("artifacts")
    expect(ok(ListChanged, { list: "artifacts" })).toBe(true)
  })
})
