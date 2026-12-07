import type { Draw } from "./pipeline.ts"

// the document body: a page with the top-right corner folded; the plus variant swaps the fold for the plus cut
const page = [[3, 2], [9.5, 2], [13, 5.5], [13, 14], [3, 14]] as const
const imageGlyph: Draw = (c) => {
  c.dot(11, 5.5, false)
  c.open([[2, 11.25], [6, 8], [9, 10.5], [11, 9], [14, 11.25]], [0, "T", "T", "T", 0])
}

export const KINDS: Record<string, Draw> = {
  document: (c) => {
    c.body(page, ["M", "T", "T", "M", "M"])
    c.by([8, 11], [8, 11], [7.25, 9.5, 11.75]).forEach((y, i, all) => c.line(5.5, y, i === all.length - 1 && all.length > 2 ? 8 : 10, y))
  },
  file: (c) => c.body(page, ["M", "T", "T", "M", "M"]),
  "file-plus": (c) => {
    c.cutShape(2, 13, [[3, 2], [3, 14], [13, 14]], ["M", "M", "M"])
  },
  "file-x": (c) => {
    c.body(page, ["M", "T", "T", "M", "M"])
    c.line(6.25, 7.25, 9.75, 10.75)
    c.line(9.75, 7.25, 6.25, 10.75)
  },
  "file-image": (c) => {
    c.body(page, ["M", "T", "T", "M", "M"])
    c.open([[5.75, 11.25], [7.75, 9.25], [9, 10.5], [10.25, 9]], [0, "T", "T", 0])
  },
  "file-download": (c) => {
    c.body(page, ["M", "T", "T", "M", "M"])
    c.line(8, 5.75, 8, 10)
    c.open([[5.75, 8], [8, 10.25], [10.25, 8]])
  },
  sheet: (c) => c.optical(() => {
      c.box(2, 2, 14, 14, "L")
      c.line(8, 2, 8, 14)
      c.line(2, 6, 14, 6)
      c.line(2, 10, 14, 10)
  }),
  table: (c) => c.optical(() => {
      c.box(2, 2, 14, 14, "L")
      c.line(2, 6.5, 14, 6.5)
      c.line(2, 10, 14, 10)
      c.line(6.5, 6.5, 6.5, 14)
  }),
  board: (c) => {
    c.box(2, 2.5, 14, 13.5, "M")
    c.line(5.75, 5.5, 5.75, 10.5)
    c.line(10.25, 5.5, 10.25, 8.5)
  },
  image: (c) => {
    c.box(2, 2.5, 14, 13.5, "M")
    imageGlyph(c)
  },
  "image-plus": (c) => {
    c.cutBox(2, 2.5, 14, 13.5, "M")
    c.open([[2, 11], [6, 7.5], [9, 10.5]], [0, "T", 0])
  },
  "image-download": (c) => {
    c.box(2, 2.5, 14, 13.5, "M")
    c.line(8, 5.5, 8, 10.5)
    c.open([[5.75, 8.5], [8, 10.75], [10.25, 8.5]])
  },
  calendar: (c) => {
    c.body([[2, 4.5], [14, 4.5], [14, 14], [2, 14]], ["M", "M", "M", "M"])
    c.line(2, 8, 14, 8)
    c.line(5.5, 2.25, 5.5, 4.5)
    c.line(10.5, 2.25, 10.5, 4.5)
  },
  "calendar-clock": (c) => {
    c.body([[2, 4.5], [14, 4.5], [14, 14], [2, 14]], ["M", "M", "M", "M"])
    c.line(5.5, 2.25, 5.5, 4.5)
    c.line(10.5, 2.25, 10.5, 4.5)
    c.open([[8, 7.5], [8, 10.5], [10.5, 10.5]], [0, "T", 0])
  },
  "calendar-plus": (c) => {
    c.body([[2, 4.5], [14, 4.5], [14, 14], [2, 14]], ["M", "M", "M", "M"])
    c.line(5.5, 2.25, 5.5, 4.5)
    c.line(10.5, 2.25, 10.5, 4.5)
    c.plus(8, 9.25, c.by(1.25, 1.5, 1.75))
  },
}
