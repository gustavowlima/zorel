// Markdown shortcuts typed at the start of a line (the space that completes them is what fires the rule).
import { Editor } from "@tiptap/core"
import { createExtensions } from "@zorel/doc-core"
import { afterEach, expect, test } from "vitest"

// An editor's DOM observer keeps a timer: destroyed after each test, it cannot fire once the test environment is gone.
const made: Editor[] = []
afterEach(() => { for (const editor of made.splice(0)) editor.destroy() })

const typed = (text: string) => {
  const editor = new Editor({ extensions: createExtensions(undefined, { rich: true }), content: "<p></p>" })
  made.push(editor)
  editor.commands.focus("end")
  for (const ch of text) {
    const { from, to } = editor.state.selection
    const handled = editor.view.someProp("handleTextInput", (f) => f(editor.view, from, to, ch, () => editor.state.tr.insertText(ch, from, to)))
    if (!handled) editor.view.dispatch(editor.state.tr.insertText(ch, from, to))
  }
  return editor
}

test.each([
  ["[ ] ", false],
  ["[] ", false],
  ["[x] ", true]
])("%j starts a checklist item", (text, done) => {
  const editor = typed(text + "a")
  expect(editor.getJSON().content?.[0]?.type).toBe("bulletList")
  expect(editor.getAttributes("listItem").task).toBe(done)
})
test("brackets mid-sentence stay text", () => {
  expect(typed("so [ ] ").getJSON().content?.[0]?.type).toBe("paragraph")
})
