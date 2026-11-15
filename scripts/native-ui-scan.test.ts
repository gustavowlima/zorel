// The native UI ratchet against the eleven regressions of the review (Shared/zorel/revisao-ui-foundation-home), end to
// end: a temporary apps/native with a known debt, its baseline written by `--update`, then each regression must fail
// the check, and things that are not hand-written sizes must not.
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { code, hits } from "./native-ui-scan.ts"

const SCRIPT = new URL("./check-native-ui.ts", import.meta.url).pathname
const HOME = `use crate::ui::{space, layout};
fn view() -> Div {
    div()
        .w(px(space::X3))
        .h(px(crate::theme::tokens::CONTROL_H))
        .max_w(px(layout::PAGE_W))
        .p(px(12.))
}
`
const APP = "fn main() {}\n"

let root = ""
const write = (file: string, text: string) => writeFileSync(join(root, file), text)
const run = (...args: string[]) =>
  Bun.spawnSync(["bun", SCRIPT, ...args], { env: { ...process.env, NATIVE_UI_ROOT: root }, stderr: "pipe" })
const passes = () => run().exitCode === 0

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "native-ui-"))
  mkdirSync(join(root, "src/screens"), { recursive: true })
  write("src/screens/home.rs", HOME)
  write("src/app.rs", APP)
  expect(run("--update").exitCode).toBe(0)
  expect(passes()).toBe(true)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const withLine = (line: string) => HOME.replace(".p(px(12.))", `.p(px(12.))\n        ${line}`)

describe("the eleven regressions of the review all fail", () => {
  test("1. a new px literal", () => {
    write("src/screens/home.rs", withLine(".w(px(13.))"))
    expect(passes()).toBe(false)
  })
  test("2. a new literal line height", () => {
    write("src/screens/home.rs", withLine(".line_height(px(17.))"))
    expect(passes()).toBe(false)
  })
  test("3. gpui's fixed utilities", () => {
    write("src/screens/home.rs", withLine(".w_6().p_3().text_xs().h_10()"))
    expect(passes()).toBe(false)
  })
  test("4. a typed literal (13.0_f32)", () => {
    write("src/screens/home.rs", withLine(".w(px(13.0_f32))"))
    expect(passes()).toBe(false)
  })
  test("5. a local constant", () => {
    write("src/screens/home.rs", `const ODD: f32 = 13.;\n${withLine(".w(px(ODD))")}`)
    expect(passes()).toBe(false)
  })
  test("6. rems", () => {
    write("src/screens/home.rs", withLine(".w(rems(0.8))"))
    expect(passes()).toBe(false)
  })
  test("7. arithmetic on literals", () => {
    write("src/screens/home.rs", withLine(".w(px(7. * 2.))"))
    expect(passes()).toBe(false)
  })
  test("8. outside screens/ and ui/ (src/app.rs)", () => {
    write("src/app.rs", "fn main() { div().w(px(13.)); }\n")
    expect(passes()).toBe(false)
  })
  test("9. after a string holding // on the same line", () => {
    write("src/screens/home.rs", withLine('.id("https://zorel.dev").w(px(13.))'))
    expect(passes()).toBe(false)
  })
  test("10. a swap in the same file (one paid, another written)", () => {
    write("src/screens/home.rs", HOME.replace(".p(px(12.))", ".p(px(14.))"))
    expect(passes()).toBe(false)
  })
  test("11. debt paid without --update fails, and after --update it can't come back", () => {
    write("src/screens/home.rs", HOME.replace("\n        .p(px(12.))", ""))
    expect(passes()).toBe(false)
    expect(run("--update").exitCode).toBe(0)
    expect(passes()).toBe(true)
    write("src/screens/home.rs", HOME)
    expect(passes()).toBe(false)
  })
})

describe("what is not a hand-written size passes", () => {
  test("comments, strings, the scales, zero, hairlines and full widths", () => {
    write(
      "src/screens/home.rs",
      withLine(
        [
          "// .w(px(13.)) in a comment",
          "/* px(9.) in a /* nested */ block */",
          '.id("px(13.) in a string")',
          ".w(px(space::X4 * 2.)).h(px(face::FACE_L)).size(icon::MD)",
          ".p_0().h_px().w_full().size_full()"
        ].join("\n        ")
      )
    )
    expect(passes()).toBe(true)
  })
})

describe("the scanner", () => {
  test("blanks comments and strings but keeps the code and its lines", () => {
    const src = 'let a = "// not a comment"; // px(1.)\nlet b = px(2.); /* px(3.) */\n'
    const out = code(src)
    expect(out.split("\n").length).toBe(src.split("\n").length)
    expect(out).toContain("px(2.)")
    expect(out).not.toContain("px(1.)")
    expect(out).not.toContain("px(3.)")
  })
  test("keeps each size as its text, with its line", () => {
    expect(hits("x\n.w(px( 13. ))\n.p_3()").map((h) => [h.key, h.line])).toEqual([
      ["px(13.)", 2],
      [".p_3()", 3]
    ])
  })
  test("tells a char literal from a lifetime", () => {
    expect(hits("fn f<'a>(x: &'a str) -> char { let _ = px(4.); 'x' }").map((h) => h.key)).toEqual(["px(4.)"])
  })
})
