// The editor's tree keeps what a page says: every Rust corpus sample goes Markdown → tree → the editor's schema → tree →
// Markdown and comes out as its canonical text; and the editor's commands write Markdown the reader gives back.
import { Editor, getSchema } from "@tiptap/core"
import { describe, expect, test } from "vitest"
import { markdownOf, treeOf } from "./editor"
import { extensions } from "./extensions"
import { parse, write } from "./markdown"
import { fromTree, type PMNode } from "./prose"

const CORPUS = [
  "Hello world\n\nSecond paragraph\n",
  "# H1\n\n###### H6\n",
  "**bold** and *italic* and ~~strike~~ and `code`\n",
  '[Zorel](https://zorel.dev "Title") and <https://x.io>\n',
  "- a\n  - b\n  - c\n- d\n",
  "- a\n\n- b\n",
  "3. x\n4. y\n",
  "- [ ] todo\n- [x] done\n",
  "> quote\n\nafter\n",
  "```rust\nfn main() {}\n```\n",
  "- item\n\n  ```js\n  let x = 1;\n  ```\n",
  "before\n\n---\n\nafter\n",
  "| a | b |\n| - | - |\n| 1 | 2 |\n\nafter\n",
  "See ![logo](logo.png) here\n",
  "A <b>bold</b> word\n",
  "line one  \nline two\n",
  "Text[^1]\n\n[^1]: note\n",
  "[`code link`](https://a.b/c)\n",
  "- # heading in an item\n",
  ""
]

const schema = getSchema(extensions)

describe("the editor's schema", () => {
  test.each(CORPUS)("accepts %j and writes it back canonical", (source) => {
    const node = schema.nodeFromJSON(treeOf(source))
    node.check()
    expect(write(fromTree(node.toJSON() as PMNode))).toBe(write(parse(source)))
  })
})

describe("the editor", () => {
  const open = (markdown: string) => new Editor({ extensions, content: treeOf(markdown) })

  test("an untouched page comes out as its canonical Markdown", () => {
    const editor = open("* a\n* b\n\n__x__\n")
    expect(markdownOf(editor)).toBe("- a\n- b\n\n**x**\n")
  })

  test("a heading, bold text and a list written by the commands are Markdown", () => {
    const editor = open("Title\n\nbody\n")
    editor.commands.setTextSelection({ from: 1, to: 6 })
    editor.commands.toggleHeading({ level: 2 })
    editor.commands.selectAll()
    editor.commands.toggleBold()
    expect(markdownOf(editor)).toBe("## **Title**\n\n**body**\n")
    expect(markdownOf(editor)).toBe(write(parse(markdownOf(editor))))
  })

  test("typing a Markdown trigger is not needed to keep a task item's box", () => {
    expect(markdownOf(open("- [x] done\n- plain\n"))).toBe("- [x] done\n- plain\n")
  })

  test("text typed in an HTML-bearing page leaves the HTML as it was", () => {
    const editor = open("<div>\nhi\n</div>\n\nafter\n")
    editor.commands.focus("end")
    editor.commands.insertContent(" more")
    expect(markdownOf(editor)).toBe("<div>\nhi\n</div>\n\nafter more\n")
  })
})
