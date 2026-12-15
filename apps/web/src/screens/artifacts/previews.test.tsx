import { cleanup, render } from "@testing-library/react"
import { afterEach, expect, test } from "vitest"
import { Preview, linesOf, rowsOfExcerpt, tableOfExcerpt } from "./previews"

afterEach(cleanup)
const meta = (kind: string, excerpt: string) => ({ id: "1", kind, excerpt, hasThumb: false, currentVersion: 1 }) as never

test("a document's excerpt becomes typed lines without marks, at most a few", () => {
  const lines = linesOf("# Plan\n\nSome **bold** [link](https://x.y) text\n- one\n- two\n1. three\n\n```js\n")
  expect(lines.map((l) => l.kind)).toEqual(["h", "p", "li", "li", "li"])
  expect(lines[1]!.text).toBe("Some bold link text")
  expect(linesOf("a\n".repeat(30)).length).toBeLessThanOrEqual(7)
})

test("a sheet's excerpt is rows of text; garbage is no rows", () => {
  expect(rowsOfExcerpt('[["a","b"],[1,"2"]]')).toEqual([["a", "b"], ["1", "2"]])
  expect(rowsOfExcerpt("nope")).toEqual([])
  expect(rowsOfExcerpt('{"a":1}')).toEqual([])
})

test("the preview is chosen by kind; a board's drawing is an image, never inline markup", () => {
  const doc = render(<Preview artifact={meta("document", "# Hello")} />)
  expect(doc.container.querySelector(".art-doc-h")?.textContent).toBe("Hello")
  cleanup()
  const board = render(<Preview artifact={meta("board", '<svg onload="x()"></svg>')} />)
  expect(board.container.querySelector("svg")).toBeNull()
  expect(board.container.querySelector("img.art-board")).not.toBeNull()
  cleanup()
  const empty = render(<Preview artifact={meta("document", "")} />)
  expect(empty.container.querySelector(".art-doc")).toBeNull() // no excerpt: the drawn blank
})

test("colour and highlight spans of the Markdown draw as styled text, never as tag text", () => {
  const lines = linesOf('A <span style="color:#ff0000">red</span> and <span style="background-color:#ffff00;color:#000000">marked</span> <u>under</u>')
  expect(lines[0]!.text).toBe("A red and marked under")
  expect(lines[0]!.runs.find((r) => r.text === "red")).toEqual({ text: "red", color: "#ff0000" })
  expect(lines[0]!.runs.find((r) => r.text === "marked")).toEqual({ text: "marked", color: "#000000", background: "#ffff00" })
  expect(lines[0]!.runs.find((r) => r.text === "under")?.underline).toBe(true)
  // a colour outside the allow-list (a name, a function) drops the tag, keeps the words
  expect(linesOf('<span style="color:red">a</span><span style="color:url(x)">b</span>')[0]!.text).toBe("ab")
  const view = render(<Preview artifact={meta("document", 'Hi <span style="color:#00ff00">there</span>')} />)
  expect(view.container.textContent).toBe("Hi there")
  expect(view.container.querySelector("span[style*='color']")?.textContent).toBe("there")
})

test("an empty artifact draws its kind's blank, and an empty board's lone background is not a white square", () => {
  const empty = render(<Preview artifact={meta("board", '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64"><rect x="0" y="0" width="64" height="64" fill="#ffffff"/></svg>')} />)
  expect(empty.container.querySelector("img.art-board")).toBeNull()
  expect(empty.container.querySelector("svg[data-part=blank]")).not.toBeNull()
  cleanup()
  const drawn = render(<Preview artifact={meta("board", '<svg viewBox="0 0 1 1"><rect width="1" height="1"/><circle r="1"/></svg>')} />)
  expect(drawn.container.querySelector("img.art-board")).not.toBeNull()
  expect(drawn.container.querySelector("svg[data-part=blank]")).toBeNull()
  cleanup()
  expect(render(<Preview artifact={meta("sheet", "")} />).container.querySelector(".art-grid-row")).not.toBeNull() // an empty sheet is its grid
  cleanup()
  for (const kind of ["document", "board", "table", "image", "pdf", "html", "diagram", "file"]) {
    expect(render(<Preview artifact={meta(kind, "")} />).container.querySelector("svg[data-part=blank]")).not.toBeNull()
    cleanup()
  }
})

test("a table card shows its real fields, ticks and coloured options; no records keeps the header over quiet rows", () => {
  const text = JSON.stringify({ cols: [{ n: "Task", k: "text" }, { n: "State", k: "select" }, { n: "Done", k: "checkbox" }], rows: [["Ship it", ["Doing", "blue"], true]] })
  const view = render(<Preview artifact={meta("table", text)} />)
  expect(view.container.textContent).toContain("Task")
  expect(view.container.querySelector(".art-tag")?.getAttribute("data-color")).toBe("blue")
  expect(view.container.querySelector(".art-tick[data-on]")).not.toBeNull()
  const filledRows = view.container.querySelectorAll(".art-table-row").length
  cleanup()
  const empty = render(<Preview artifact={meta("table", JSON.stringify({ cols: [{ n: "Task", k: "text" }], rows: [] }))} />)
  expect(empty.container.textContent).toBe("Task")
  expect(empty.container.querySelector(".art-tag")).toBeNull()
  expect(empty.container.querySelectorAll(".art-table-row").length).toBe(filledRows) // one render path
  expect(tableOfExcerpt("nope")).toBeNull()
})

test("a sheet card is a lettered grid with numbers to the right, padded to a screenful", () => {
  const view = render(<Preview artifact={meta("sheet", '[["Item","Qty"],["Tea","12"]]')} />)
  expect(view.container.querySelectorAll(".art-grid-row").length).toBeGreaterThanOrEqual(10)
  expect(view.container.querySelector(".art-grid-cell[data-num]")?.textContent).toBe("12")
})
