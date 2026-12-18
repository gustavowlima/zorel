import { expect, test } from "vitest"
import { lineDiff, scopeParts, skillLists, stripFrontMatter, titleOf } from "./skills"

const memory = (id: string, title: string, state: string, text = `Steps for ${title}`, kind = "skill") =>
  ({ id, title, state, text, kind, scope: "user" }) as never

test("a skill file shows without its front matter", () => {
  expect(stripFrontMatter("---\nname: x\n---\n\n# Steps")).toBe("# Steps")
  expect(stripFrontMatter("# No header")).toBe("# No header")
})

test("a skill without a title shows the first line of its steps", () => {
  expect(titleOf({ title: "", text: "Do this\nthen that" })).toBe("Do this")
  expect(titleOf({ title: "Name", text: "x" })).toBe("Name")
})

test("a changed line is removed then added between the lines kept", () => {
  const lines = lineDiff("a\nb\nc", "a\nX\nc")
  expect(lines.map((l) => l.kind)).toEqual(["context", "removed", "added", "context"])
  expect([lines[1]!.old, lines[1]!.new]).toEqual([2, undefined])
  expect([lines[2]!.old, lines[2]!.new]).toEqual([undefined, 2])
  expect(lines[3]!.new).toBe(3)
  expect(lines[2]!.text).toBe("X")
})

test("lines added or removed at the end show as such", () => {
  const kinds = (a: string, b: string) => lineDiff(a, b).map((l) => l.kind)
  expect(kinds("", "x")).toEqual(["added"])
  expect(kinds("x\ny", "x")).toEqual(["context", "removed"])
  expect(kinds("x", "x")).toEqual(["context"])
})

test("archived skills are listed apart and the search narrows every list", () => {
  const all = [memory("m1", "Write tests", "active"), memory("m2", "Old recipe", "forgotten"), memory("m3", "A fact", "active", "x", "fact"), memory("m4", "Waiting", "pending")]
  const files = [{ path: "/a", name: "Lint", description: "Fix style", source: "claude", enabled: true }, { path: "/b", name: "Other", description: "", source: "codex", plugin: "tests-plugin", enabled: false }] as never
  const none = skillLists(all, files, "")
  expect(none.active.map((m) => m.id)).toEqual(["m1"]) // facts and pending ones are not listed
  expect(none.archived.map((m) => m.id)).toEqual(["m2"])
  expect(none.files).toHaveLength(2)
  const found = skillLists(all, files, " TESTS ")
  expect(found.active.map((m) => m.id)).toEqual(["m1"])
  expect(found.archived).toEqual([])
  expect(found.files.map((f) => f.name)).toEqual(["Other"]) // found by its plugin's name
})

test("a scope names a project, an agent or every chat", () => {
  expect(scopeParts("project:p1")).toEqual({ kind: "project", id: "p1" })
  expect(scopeParts("agent:a1")).toEqual({ kind: "agent", id: "a1" })
  expect(scopeParts("user")).toEqual({ kind: "user", id: "" })
})
