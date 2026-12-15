// Artifact documents keep what Markdown cannot say (rich mode): tables, images, underline and fonts. Reading and writing
// them again keeps the text (a fixed point), the plain reader (memory pages) is unchanged, and nothing outside the
// allow-lists survives as a mark.
import { getSchema } from "@tiptap/core"
import { describe, expect, test } from "bun:test"
import { createExtensions } from "./extensions"
import { type Document, parse, write } from "./markdown"
import { fromTree, type PMNode, toTree } from "./prose"
import { htmlTag, safeImageUrl } from "./rich"

const richTree = (source: string): PMNode => toTree(parse(source, { rich: true }), true)
const roundTrip = (source: string) => write(fromTree(richTree(source)))
const schema = getSchema(createExtensions(() => "Done", { rich: true }))
const find = (node: PMNode, type: string): PMNode[] => [...(node.type === type ? [node] : []), ...(node.content ?? []).flatMap((each) => find(each, type))]

describe("tables", () => {
  const TABLES = [
    "| a | b |\n| --- | --- |\n| 1 | 2 |\n",
    "| Name | Qty |\n| :--- | ---: |\n| **bold** | `x` |\n| [l](https://a.b) | |\n",
    "a|b\n-|-\n1|2\n", // not canonical: kept as it was while untouched
    "| a \\| b | c |\n| :---: | --- |\n| x | y |\n",
    "- item\n\n  | a | b |\n  | - | - |\n  | 1 | 2 |\n"
  ]
  test.each(TABLES)("an untouched table is written as it was: %#", (source) => {
    expect(roundTrip(source)).toBe(source)
  })
  test("the tree has real table nodes, a header row and one paragraph per cell", () => {
    const tree = richTree(TABLES[0]!)
    expect(find(tree, "tableHeader")).toHaveLength(2)
    expect(find(tree, "tableCell")).toHaveLength(2)
    expect(find(tree, "rawBlock")).toHaveLength(0)
    expect(() => schema.nodeFromJSON(tree).check()).not.toThrow()
  })
  test("the plain schema keeps a table as its source", () => {
    expect(find(toTree(parse(TABLES[0]!)), "rawBlock")).toHaveLength(1)
  })
  test("an edited table is written canonically and reads back the same", () => {
    const tree = richTree(TABLES[2]!)
    const cell = find(tree, "tableCell")[0]!
    cell.content = [{ type: "paragraph", content: [{ type: "text", text: "x | y", marks: [{ type: "bold" }] }] }]
    const text = write(fromTree(tree))
    expect(text).toBe("| a | b |\n| --- | --- |\n| **x \\| y** | 2 |\n")
    expect(roundTrip(text)).toBe(text)
  })
  test("a row or a column added in the editor is padded and written", () => {
    const tree = richTree(TABLES[0]!)
    const table = find(tree, "table")[0]!
    table.content!.push({ type: "tableRow", content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "3" }] }] }] })
    expect(write(fromTree(tree))).toBe("| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 |  |\n")
  })
  test("alignment survives an edit", () => {
    const tree = richTree(TABLES[1]!)
    find(tree, "tableHeader")[0]!.content = [{ type: "paragraph", content: [{ type: "text", text: "Item" }] }]
    expect(write(fromTree(tree)).split("\n")[1]).toBe("| :--- | ---: |")
  })
  test("a break inside a cell becomes a space (a row is one line)", () => {
    const tree = richTree(TABLES[0]!)
    find(tree, "tableCell")[0]!.content = [{ type: "paragraph", content: [{ type: "text", text: "a" }, { type: "hardBreak" }, { type: "text", text: "b" }] }]
    expect(write(fromTree(tree))).toContain("| a b | 2 |")
  })
})

describe("images", () => {
  test.each(["![logo](https://example.com/a.png)\n", "text ![alt \\[x\\]](/api/artifacts/abc/bytes \"A title\") more\n", "![](rel/pic.png)\n"])("round trip: %#", (source) => {
    expect(roundTrip(source)).toBe(source)
  })
  test("an image is an inline node with its address, alt and title", () => {
    const [image] = find(richTree("![a cat](/api/artifacts/x/bytes \"Cat\")"), "image")
    expect(image!.attrs).toEqual({ src: "/api/artifacts/x/bytes", alt: "a cat", title: "Cat" })
    expect(() => schema.nodeFromJSON(richTree("![a](https://x.y/z.png)")).check()).not.toThrow()
  })
  test.each(["javascript:alert(1)", "data:image/png;base64,AAAA", "http://plain.example/a.png", "//evil.example/a.png", "file:///etc/passwd", "blob:abc", "vbscript:x"])("an unsafe address is never an image: %s", (url) => {
    expect(safeImageUrl(url)).toBe(false)
    const source = `![x](${url})`
    // read: kept as source text, not an image node; written back as it was
    expect(find(richTree(source), "image")).toHaveLength(0)
    expect(roundTrip(source).trim()).toBe(source)
    // written from the editor: dropped
    const tree: PMNode = { type: "doc", content: [{ type: "paragraph", content: [{ type: "image", attrs: { src: url, alt: "x", title: null } }] }] }
    expect(write(fromTree(tree)).trim()).toBe("")
  })
  test("allowed addresses", () => {
    for (const url of ["https://a.b/c.png", "/api/artifacts/id/bytes", "images/a.png"]) expect(safeImageUrl(url)).toBe(true)
  })
  test("the plain reader keeps an image as source, as before", () => {
    const doc: Document = parse("![a](https://x.y/z.png)")
    expect(JSON.stringify(doc)).toContain('"verbatim":true')
  })
})

describe("underline, font family and size", () => {
  const SOURCES = [
    "a <u>under</u> b\n",
    '<span style="font-family:Georgia">serif</span> and <span style="font-size:24px">big</span>\n',
    '<span style="font-family:Courier New;font-size:12px">mono</span>\n',
    '<span style="font-size:18px"><u>**bold, under, 18**</u></span> tail\n',
    "# <u>Title</u>\n",
    "**<u>x</u>** y\n"
  ]
  test.each(SOURCES)("round trip and fixed point: %#", (source) => {
    const once = roundTrip(source)
    expect(roundTrip(once)).toBe(once)
  })
  test.each(SOURCES.slice(0, 5))("canonical sources are written as they were: %#", (source) => {
    expect(roundTrip(source)).toBe(source)
  })
  test("they become marks of the live document", () => {
    const [text] = find(richTree('<span style="font-family:Georgia;font-size:24px"><u>x</u></span>'), "text")
    expect(text!.marks).toEqual([{ type: "underline" }, { type: "textStyle", attrs: { fontFamily: "Georgia", fontSize: "24px" } }])
  })
  test("marks written from the editor reach the snapshot, and only allow-listed fonts do", () => {
    const tree: PMNode = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "ok", marks: [{ type: "underline" }, { type: "textStyle", attrs: { fontFamily: "Verdana", fontSize: "32px" } }] },
            { type: "text", text: "bad", marks: [{ type: "textStyle", attrs: { fontFamily: "evil;} body{", fontSize: "9999px" } }] }
          ]
        }
      ]
    }
    expect(write(fromTree(tree))).toBe('<span style="font-family:Verdana;font-size:32px"><u>ok</u></span>bad\n')
  })
  test("a text colour and a highlight (#rrggbb) round trip, become textStyle attrs, and a short hex is canonicalised", () => {
    const source = '<span style="color:#ff8800;background-color:#ffe680">hot</span> and <span style="font-size:18px;color:#00aaff">blue</span>\n'
    expect(roundTrip(source)).toBe(source)
    expect(roundTrip(roundTrip(source))).toBe(source)
    const [text] = find(richTree('<span style="color:#F80">x</span>'), "text")
    expect(text!.marks).toEqual([{ type: "textStyle", attrs: { fontFamily: null, fontSize: null, color: "#ff8800" } }])
    const tree: PMNode = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "ok", marks: [{ type: "textStyle", attrs: { color: "#ABCDEF", backgroundColor: "#ffe680" } }] }, { type: "text", text: "bad", marks: [{ type: "textStyle", attrs: { color: "red", backgroundColor: "#12345" } }] }] }] }
    expect(write(fromTree(tree))).toBe('<span style="color:#abcdef;background-color:#ffe680">ok</span>bad\n')
  })
  test("markers keep flanking: emphasis next to a letter still reads back", () => {
    const source = "a**<u>b</u>**c\n"
    const text = roundTrip(source)
    expect(roundTrip(text)).toBe(text)
    expect(text).toContain("<u>")
  })
  test("any other HTML stays source text, never a mark", () => {
    for (const html of ['<span style="color:red">x</span>', '<span style="color:#12345">x</span>', '<span style="background-color:rgb(1,2,3)">x</span>', '<span style="font-family:evil">x</span>', '<span onclick="x()">x</span>', "<u class=\"a\">x</u>", '<span style="font-size:9999px">x</span>']) {
      const tree = richTree(html)
      expect(find(tree, "verbatim").length).toBeGreaterThan(0)
      expect(JSON.stringify(tree)).not.toContain("textStyle")
      expect(JSON.stringify(tree)).not.toContain("underline")
      expect(roundTrip(html).trim()).toBe(html)
    }
  })
  test("an unclosed tag stays source text", () => {
    for (const source of ["<u>never closed", "closed</u> first"]) expect(roundTrip(source).trim()).toBe(source)
  })
  test("a crossing pair loses no text and settles after two rounds", () => {
    const once = roundTrip('<u><span style="font-size:12px">x</u></span>')
    expect(once).toContain("x")
    const twice = roundTrip(once)
    expect(roundTrip(twice)).toBe(twice)
  })
  test("the plain reader (memory pages) keeps `<u>` as source, as before", () => {
    const doc = parse("a <u>b</u> c")
    expect(JSON.stringify(doc)).not.toContain("underline")
    expect(write(doc)).toBe("a <u>b</u> c\n")
  })
  test("tag recognition", () => {
    expect(htmlTag("<u>")).toEqual({ name: "u", close: false })
    expect(htmlTag('<span style="font-family:Arial">')?.font).toEqual({ family: "Arial" })
    expect(htmlTag('<span style="font-family:Arial;color:red">')).toBeNull()
    expect(htmlTag("<script>")).toBeNull()
  })
})

describe("live fields", () => {
  const trip = (md: string, rich = true) => write(parse(md, { rich })).trimEnd()
  test.each([
    ["Updated {{updatedAt}} by {{lastEditor}}.", "Updated {{updatedAt}} by {{lastEditor}}."],
    ["{{today}}", "{{today}}"],
    ["{{unknown}} stays text", "{{unknown}} stays text"],
    ["literal \\{{today}} and real {{today}}", "literal \\{{today}} and real {{today}}"],
    ["braces {not a field} {{}}", "braces {not a field} {{}}"]
  ])("rich round trip: %s", (md, out) => expect(trip(md)).toBe(out))
  test("a token is a field node in the tree, an escaped one is text", () => {
    const content = richTree("a {{creator}} \\{{today}}").content![0]!.content!
    expect(content.map((n) => n.type)).toEqual(["text", "field", "text"])
    expect(content[1]!.attrs).toEqual({ kind: "creator" })
    expect(content[2]!.text).toBe(" {{today}}")
  })
  test("plain (memory) mode keeps the token as text", () => {
    expect(toTree(parse("a {{creator}}")).content![0]!.content!.map((n) => n.type)).toEqual(["text"])
    // The writer is one for both modes: a literal token is written escaped, which both readers take as text.
    expect(trip("a {{creator}}", false)).toBe("a \\{{creator}}")
  })
  test("a literal token typed as text is written escaped and reads back as text", () => {
    const md = trip("\\{{today}}")
    expect(md).toBe("\\{{today}}")
    expect(richTree(md).content![0]!.content!.map((n) => n.type)).toEqual(["text"])
  })
  test("the editor schema has the field node in rich mode only", () => {
    expect("field" in getSchema(createExtensions(undefined, { rich: true })).nodes).toBe(true)
    expect("field" in getSchema(createExtensions()).nodes).toBe(false)
  })
})
