import { markdownOf, createExtensions, treeOf } from "@zorel/doc-core"
import { Editor } from "@tiptap/core"
import { expect, test } from "vitest"
import { referenced } from "./notes-editor"

const segments = [0, 1, 2].map((seq) => ({ seq, startMs: seq * 1000, meetingId: "m", endMs: seq * 1000 + 500, gap: false, speaker: "Ana", text: `line ${seq + 1}` }))

test("a citation link finds its transcript lines", () => {
  expect(referenced("zorel:segment/1,3", segments).map((s) => s.seq)).toEqual([0, 2])
  expect(referenced("zorel:segment/9", segments)).toEqual([])
})

test("a citation survives the editor's markdown round trip", () => {
  const source = "- Ship it [↗](zorel:segment/1,3)"
  const editor = new Editor({ extensions: createExtensions(() => "done", { rich: true }), content: treeOf(source, true) })
  expect(markdownOf(editor)).toContain("[↗](zorel:segment/1,3)")
  editor.destroy() // its DOM observer's timer must not outlive the test
})

test("markdownOf writes block ids after an edit (NotesEditor strips them)", () => {
  const editor = new Editor({ extensions: createExtensions(() => "done", { rich: true }), content: treeOf("## Title", true) })
  editor.commands.insertContent("x")
  expect(markdownOf(editor)).toContain("zid:")
  editor.destroy()
})

test("old [#n] citations become one link per statement", async () => {
  const { linkReferences } = await import("./notes-editor")
  expect(linkReferences("Jean passed them [#3] [#6] [#7].")).toBe("Jean passed them [↗](zorel:segment/3,6,7).")
})
