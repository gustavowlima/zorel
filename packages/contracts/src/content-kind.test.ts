import { describe, expect, test } from "bun:test"
import { type ContentKind, KIND_CAPS, kindOfFence, kindOfFile } from "./content-kind.ts"

describe("kindOfFile", () => {
  const table: Array<[string, string | undefined, ContentKind]> = [
    ["notes.md", undefined, "markdown"],
    ["NOTES.MD", undefined, "markdown"],
    ["app.ts", undefined, "code"],
    ["a.png", undefined, "image"],
    ["a.JPEG", undefined, "image"],
    ["data.csv", undefined, "csv"],
    ["book.xlsx", undefined, "sheet"],
    ["doc.pdf", undefined, "pdf"],
    ["song.mp3", undefined, "audio"],
    ["clip.mp4", undefined, "video"],
    ["page.html", undefined, "html"],
    ["logo.svg", "image/svg+xml", "unsupported"],
    ["C:\\Users\\me\\notes.md", undefined, "markdown"],
    ["\\\\server\\share\\a.csv", undefined, "csv"],
    ["dir.d/readme", "text/plain", "text"],
    [".png", undefined, "unsupported"],
    ["README", undefined, "unsupported"],
    ["blob.bin", "application/octet-stream", "unsupported"],
    ["noext", "text/markdown; charset=utf-8", "markdown"],
    ["noext", "text/x-unknown", "text"],
    ["a.md", "image/png", "markdown"] // the extension wins over a lying mime
  ]
  for (const [name, mime, kind] of table) test(`${name} (${mime ?? "no mime"}) is ${kind}`, () => expect(kindOfFile(name, mime).kind).toBe(kind))

  test("size over the cap is too large, at the cap is not", () => {
    expect(kindOfFile("a.md", undefined, KIND_CAPS.text + 1).tooLarge).toBe(true)
    expect(kindOfFile("a.md", undefined, KIND_CAPS.text).tooLarge).toBe(false)
    expect(kindOfFile("a.png", undefined, KIND_CAPS.image + 1).tooLarge).toBe(true)
    expect(kindOfFile("a.bin", undefined, 10 ** 12).tooLarge).toBe(false) // unsupported has no cap to exceed
  })
})

describe("kindOfFence", () => {
  const table: Array<[string | undefined, ContentKind]> = [["mermaid", "mermaid"], ["Math", "math"], ["latex", "math"], ["csv", "csv"], ["html", "html"], ["ts", "code"], ["", "code"], [undefined, "code"]]
  for (const [lang, kind] of table) test(`${lang ?? "none"} is ${kind}`, () => expect(kindOfFence(lang)).toBe(kind))
})
