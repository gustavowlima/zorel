// A page's Markdown as a document and back (spec 036; the port of crates/zorel-markdown model, parse and write). The
// editor edits a ProseMirror tree (prose.ts); this module is what makes the text that goes in and out canonical: a page
// read and written again keeps what it says, and the written text is a fixed point (the Rust round trip tests,
// markdown.test.ts). What the editor does not model (HTML, footnotes, tables) is kept as the source it was read from
// (`raw` blocks and `verbatim` runs), so saving a page never drops any of it.

export type { Align, Block, Document, Font, Image, Item, Link, List, Marks, ParseOptions, Run } from "./markdown-model"
export { noMarks, normalize, run } from "./markdown-model"
export { parse } from "./markdown-parse"
export { tableMarkdown, write } from "./markdown-write"
