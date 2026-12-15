import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import { Api } from "./api.ts"
import { ArtifactNotFound, ArtifactRef, ArtifactsGroup, ArtifactShare, isEditableKind, KIND_OPS, NewArtifact, SelectionContext } from "./artifacts.ts"
import { DocOp } from "./doc.ts"
import { TableOp } from "./table.ts"
import { Awareness } from "./live.ts"
import { ListChanged } from "./events.ts"

const ok = (schema: Schema.Top, value: unknown) => Schema.is(schema as Schema.Schema<unknown>)(value)

describe("artifacts contracts", () => {
  test("editable kinds are the ones with ops", () => {
    for (const kind of ["document", "sheet", "board", "table"]) expect(isEditableKind(kind) && kind in KIND_OPS).toBe(true)
    expect(isEditableKind("image")).toBe(false)
  })
  test("table ops validate", () => {
    expect(ok(TableOp, { op: "addRecord", cells: { Title: "x", Done: true } })).toBe(true)
    expect(ok(TableOp, { op: "addField", name: "Status", type: "select", options: [{ label: "Todo", color: "red" }] })).toBe(true)
    expect(ok(TableOp, { op: "addField", name: "Who", type: "person" })).toBe(false)
    expect(ok(TableOp, { op: "addOption", field: "f", label: "A", color: "chartreuse" })).toBe(false)
    expect(ok(TableOp, { op: "setView", filter: [{ field: "Status", op: "is", value: "Todo" }], sort: [{ field: "Title", dir: "asc" }] })).toBe(true)
    expect(ok(TableOp, { op: "setView", filter: [{ field: "Status", op: "like" }] })).toBe(false)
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
  test("page ops and references validate", () => {
    expect(ok(DocOp, { op: "add_page", title: "Plan" })).toBe(true)
    expect(ok(DocOp, { op: "append", markdown: "x", page: "p2" })).toBe(true)
    expect(ok(DocOp, { op: "delete_page", page: "" })).toBe(false)
    expect(ok(DocOp, { op: "reorder_pages", order: ["p1", "ab12cd"] })).toBe(true)
    expect(ok(ArtifactRef, { artifactId: "a1", anchor: { kind: "block", id: "abcd1234" } })).toBe(true)
    expect(ok(ArtifactRef, { artifactId: "a1", anchor: { kind: "paragraph", id: "x" } })).toBe(false)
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
