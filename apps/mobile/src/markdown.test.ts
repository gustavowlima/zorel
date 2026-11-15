import { describe, expect, test } from "bun:test"
import { codePreview, hostOf, inlineText, parse } from "./markdown.ts"

describe("a reply's Markdown, node by node (design spec §11.2)", () => {
  test("paragraphs with bold, italic, strikethrough and inline code", () => {
    const [p] = parse("Um **forte** e *leve*, ~~velho~~ e `bun test`.")
    expect(p).toEqual({
      t: "p",
      inlines: [
        { t: "text", text: "Um ", strong: false, em: false, del: false },
        { t: "text", text: "forte", strong: true, em: false, del: false },
        { t: "text", text: " e ", strong: false, em: false, del: false },
        { t: "text", text: "leve", strong: false, em: true, del: false },
        { t: "text", text: ", ", strong: false, em: false, del: false },
        { t: "text", text: "velho", strong: false, em: false, del: true },
        { t: "text", text: " e ", strong: false, em: false, del: false },
        { t: "code", text: "bun test" },
        { t: "text", text: ".", strong: false, em: false, del: false }
      ]
    })
  })
  test("every heading level is the same block (never bigger than the chat's title)", () => {
    expect(parse("# Um\n\n###### Seis").map((b) => b.t)).toEqual(["heading", "heading"])
  })
  test("lists: numbered with their start, tasks, and two levels at most", () => {
    const [list] = parse("3. três\n4. quatro\n   - a\n     - b\n       - c\n- [x] feito\n")
    expect(list).toMatchObject({ t: "list", ordered: true, start: 3, level: 1 })
    const nested = list?.t === "list" ? list.items[1]?.blocks[1] : undefined
    expect(nested).toMatchObject({ t: "list", level: 2 })
    const deeper = nested?.t === "list" ? nested.items[0]?.blocks[1] : undefined
    expect(deeper).toMatchObject({ t: "list", level: 2 }) // a third level stays on the second
    const tasks = parse("- [ ] fazer\n- [x] feito")[0]
    expect(tasks?.t === "list" ? tasks.items.map((i) => i.check) : []).toEqual([false, true])
  })
  test("links keep their address; a bare URL is a link too (GFM)", () => {
    const [p] = parse("Veja [o painel](https://zorel.dev/painel) ou https://example.com/a")
    const links = p?.t === "p" ? p.inlines.filter((i) => i.t === "link") : []
    expect(links.map((l) => (l.t === "link" ? l.href : ""))).toEqual(["https://zorel.dev/painel", "https://example.com/a"])
  })
  test("an image is a chip, never loaded", () => {
    const [p] = parse("![gráfico de vendas](https://cdn.example.com/x.png)")
    expect(p).toEqual({ t: "p", inlines: [{ t: "image", alt: "gráfico de vendas", href: "https://cdn.example.com/x.png" }] })
  })
  test("code blocks keep their language; mermaid is a code block", () => {
    expect(parse("```ts\nconst a = 1\n```")).toEqual([{ t: "code", lang: "ts", text: "const a = 1" }])
    expect(parse("```mermaid\ngraph TD\n```")[0]).toMatchObject({ t: "code", lang: "mermaid" })
  })
  test("quotes, tables and rules", () => {
    expect(parse("> dito")[0]).toMatchObject({ t: "quote", blocks: [{ t: "p" }] })
    const [table] = parse("| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |")
    expect(table?.t === "table" ? [table.head.map(inlineText), table.rows.map((r) => r.map(inlineText))] : null).toEqual([
      ["a", "b"],
      [
        ["1", "2"],
        ["3", "4"]
      ]
    ])
    expect(parse("antes\n\n---\n\ndepois").map((b) => b.t)).toEqual(["p", "rule", "p"])
  })
  test("raw HTML stays text", () => {
    expect(inlineText(parse("<b>oi</b> <script>x()</script>").flatMap((b) => (b.t === "p" ? b.inlines : [])))).toContain("<script>")
  })
})

describe("around the Markdown", () => {
  test("a link's host, whole, without invisible characters or a user part", () => {
    expect(hostOf("https://zorel.dev/a?b=1#c")).toBe("zorel.dev")
    expect(hostOf("https://user:pw@pay.example.com/x")).toBe("pay.example.com")
    expect(hostOf("https://pay​.example‮.com/")).toBe("pay.example.com")
    expect(hostOf("mailto:ana@example.com")).toBe("mailto:ana@example.com")
  })
  test("a long code block shows 14 lines until opened", () => {
    const text = Array.from({ length: 20 }, (_, i) => `l${i}`).join("\n")
    expect(codePreview(text, false)).toMatchObject({ total: 20, cut: true })
    expect(codePreview(text, false).shown.split("\n")).toHaveLength(14)
    expect(codePreview(text, true)).toMatchObject({ shown: text, cut: false })
    expect(codePreview("a\nb", false)).toMatchObject({ cut: false, total: 2 })
  })
})
