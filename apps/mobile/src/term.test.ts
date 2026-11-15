// The terminal's line screen against what shells really send: a prompt in colour, line editing, erase, clear, escapes
// cut between chunks, and the key bar's bytes.
import { expect, test } from "bun:test"
import { EMPTY_TERM, feed, gridOf, lastOutput, MAX_LINES, spansOf, terminalPath, textOf, withCtrl } from "./term.ts"

const run = (...chunks: string[]) => chunks.reduce(feed, EMPTY_TERM)

test("lines, carriage return and tab", () => {
  expect(textOf(run("one\r\ntwo\r\n"))).toBe("one\ntwo\n")
  expect(textOf(run("loading 10%\rloading 99%\r\n"))).toBe("loading 99%\n")
  expect(textOf(run("a\tb"))).toBe("a       b")
})

test("a prompt in colour becomes runs of one style", () => {
  const t = run("\x1b[1;32mana@team\x1b[0m:\x1b[34m~/loja\x1b[39m$ ls")
  expect(spansOf(t.lines[0]!)).toEqual([
    { text: "ana@team", fg: "green", bold: true },
    { text: ":", fg: undefined, bold: undefined },
    { text: "~/loja", fg: "blue", bold: undefined },
    { text: "$ ls", fg: undefined, bold: undefined }
  ])
  // 256 and true colours are skipped without eating the next parameter.
  expect(spansOf(run("\x1b[38;5;196;1mx").lines[0]!)).toEqual([{ text: "x", fg: undefined, bold: true }])
})

test("line editing: backspace, cursor along the line, erase to the end", () => {
  expect(textOf(run("$ lss\b\x1b[K"))).toBe("$ ls")
  expect(textOf(run("$ git stauts\x1b[3D\x1b[Ktus"))).toBe("$ git status")
  expect(textOf(run("abc\x1b[2K\rxy"))).toBe("xy")
})

test("clear screen, titles and modes leave nothing behind", () => {
  expect(textOf(run("old\r\nstuff\x1b[H\x1b[2Jnew"))).toBe("new")
  expect(textOf(run("\x1b]0;ana@team: ~\x07\x1b[?2004h$ "))).toBe("$")
})

test("an escape cut between chunks waits for the rest", () => {
  const t = run("\x1b[3", "1mred\x1b[0m")
  expect(spansOf(t.lines[0]!)).toEqual([{ text: "red", fg: "red", bold: undefined }])
})

test("only the last lines are kept, and the last output reads aloud", () => {
  const many = run(Array.from({ length: MAX_LINES + 50 }, (_, i) => `line ${i}`).join("\r\n"))
  expect(many.lines).toHaveLength(MAX_LINES)
  expect(lastOutput(run("$ ls\r\na.ts\r\nb.ts\r\n\r\n$ "), 3)).toBe("a.ts\nb.ts\n$")
})

test("the key bar and the grid", () => {
  expect(withCtrl("c")).toBe("\x03")
  expect(withCtrl("D")).toBe("\x04")
  expect(withCtrl("1")).toBe("1")
  expect(gridOf(390, 500, 12.5, 18)).toEqual({ c: 52, r: 27 })
  expect(terminalPath("c 1", { c: 52, r: 27 }, "s1")).toBe("/api/terminals?chat=c%201&cols=52&rows=27&session=s1")
})
