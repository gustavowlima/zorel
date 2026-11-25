// The native UI ratchet against the eleven regressions of the review (Shared/zorel/revisao-ui-foundation-home), end to
// end: a temporary apps/desktop with a known debt, its baseline written by `--update`, then each regression must fail
// the check, and things that are not hand-written sizes must not.
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { code, compareScales, hits, SCALE_FILES, type Scales, scaleConstants } from "./native-ui-scan.ts"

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

describe("the second review's gaps (M1′) all fail", () => {
  test("a sum that starts with a scale", () => {
    write("src/screens/home.rs", withLine(".w(px(space::X3 + 13.))"))
    expect(passes()).toBe(false)
  })
  test("a fraction of a scale", () => {
    write("src/screens/home.rs", withLine(".h(px(tokens::ROW_H * 1.7))"))
    expect(passes()).toBe(false)
  })
  test("Pixels( written directly", () => {
    write("src/screens/home.rs", withLine(".w(Pixels(13.))"))
    expect(passes()).toBe(false)
  })
  test("a face sized by a local constant", () => {
    write("src/screens/home.rs", `const ODD: f32 = 13.;\n${withLine(".size(ODD)")}`)
    expect(passes()).toBe(false)
  })
  test("a GPUI font utility, even after --update", () => {
    write("src/screens/home.rs", withLine(".text_sm()"))
    expect(passes()).toBe(false)
    expect(run("--update").exitCode).toBe(0)
    expect(passes()).toBe(false)
  })
  test("a thick gpui border", () => {
    write("src/screens/home.rs", withLine(".border_2()"))
    expect(passes()).toBe(false)
  })
  test("a text size on a scale without its line height (the third review's L9)", () => {
    write("src/screens/home.rs", withLine(".text_size(px(crate::theme::tokens::TEXT_SMALL))"))
    expect(passes()).toBe(false)
    expect(new TextDecoder().decode(run().stderr)).toContain("type_step")
  })
  test("a raw text size, even on a scale with its line height (type roles); the type steps' own file is exempt", () => {
    const raw = ".text_size(px(tokens::TEXT_BODY)).line_height(px(tokens::LEADING_BODY))"
    write("src/screens/home.rs", withLine(raw))
    expect(passes()).toBe(false)
    expect(new TextDecoder().decode(run().stderr)).toContain("type_step")
    write("src/screens/home.rs", HOME)
    mkdirSync(join(root, "src/ui"), { recursive: true })
    write("src/ui/type_scale.rs", `fn f(s: Div) -> Div { s${raw} }\n`)
    expect(passes()).toBe(true)
  })
  test("a new number posing as a scale (pub const in ui/layout.rs)", () => {
    mkdirSync(join(root, "src/ui"), { recursive: true })
    write("src/ui/layout.rs", "pub const ODD: f32 = 13.;\n")
    write("src/screens/home.rs", withLine(".w(px(layout::ODD))"))
    expect(passes()).toBe(false)
    // Reviewed and recorded, it is a scale like the others.
    expect(run("--update").exitCode).toBe(0)
    expect(passes()).toBe(true)
    write("src/ui/layout.rs", "pub const ODD: f32 = 14.;\n")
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
          ".p_0().h_px().w_full().size_full()",
          ".mt(px(-space::X1)).h(px(tokens::ROW_H / 2.)).w(px(space::X3 * 2_f32))",
          ".size(Size::Sm).size(face).size(crate::ui::face::FACE_S).size(px(space::X4))",
          ".border_1().border_l_1().border_0()",
          ".type_size(Step::Small)"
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
  test("the .px() padding method isn't a size; its argument is", () => {
    expect(hits(".px(px(space::X2_5)).px(px(13.))").map((h) => h.key)).toEqual(["px(13.)"])
  })
  test("keeps each size as its text, with its line", () => {
    expect(hits("x\n.w(px( 13. ))\n.p_3()").map((h) => [h.key, h.line])).toEqual([
      ["px(13.)", 2],
      [".p_3()", 3]
    ])
  })
  test("a text size needs a line height on the same element, before or after it", () => {
    const keys = (src: string) => hits(src).map((h) => h.key)
    expect(keys("div().text_size(px(tokens::TEXT_SMALL)).child(x)")).toEqual([
      ".text_size(px(tokens::TEXT_SMALL)) without line_height"
    ])
    // With its line height it is still raw (outside ui/type_scale.rs), only without the suffix.
    expect(keys("div().line_height(px(tokens::LEADING_SMALL)).text_size(px(tokens::TEXT_SMALL))")).toEqual([
      ".text_size(px(tokens::TEXT_SMALL))"
    ])
    expect(
      hits(".when(big, |d| d.text_size(px(tokens::TEXT_LEAD)).line_height(px(tokens::LEADING_LEAD)))", "src/ui/type_scale.rs")
    ).toEqual([])
    // A line height on a child is another element's.
    expect(keys("div().text_size(px(tokens::TEXT_SMALL)).child(div().line_height(px(tokens::LEADING_SMALL)))")).toEqual([
      ".text_size(px(tokens::TEXT_SMALL)) without line_height"
    ])
  })
  test("tells a char literal from a lifetime", () => {
    expect(hits("fn f<'a>(x: &'a str) -> char { let _ = px(4.); 'x' }").map((h) => h.key)).toEqual(["px(4.)"])
  })
})

describe("the scales' own numbers", () => {
  test("a scale constant is one with a number of its own, not another scale's name", () => {
    const src = "pub const X3: f32 = 12.;\npub const PAD: f32 = space::X5;\nconst LOCAL: f32 = 3.;\npub const HALF: f32 = X3 / 2.;\n// pub const GONE: f32 = 9.;\n"
    expect(scaleConstants(src)).toEqual({ X3: "12.", HALF: "X3 / 2." })
  })
  test("new, changed and removed ones are reported", () => {
    const reviewed: Scales = { "src/ui/icon.rs": { MD: "16.", SM: "15." } }
    expect(compareScales(reviewed, { "src/ui/icon.rs": { MD: "16.", SM: "15." } })).toEqual([])
    expect(compareScales(reviewed, { "src/ui/icon.rs": { MD: "17.", XL: "20." } })).toEqual([
      "  src/ui/icon.rs: MD 16. → 17.",
      "  src/ui/icon.rs: SM 15. → removida",
      "  src/ui/icon.rs: XL nova → 20."
    ])
  })
  test("the app's scale files match the reviewed list (apps/desktop/ui-scales.json)", () => {
    const native = new URL("../apps/desktop/", import.meta.url).pathname
    const reviewed: Scales = JSON.parse(readFileSync(join(native, "ui-scales.json"), "utf8"))
    const now: Scales = Object.fromEntries(SCALE_FILES.map((f) => [f, scaleConstants(readFileSync(join(native, f), "utf8"))]))
    expect(compareScales(reviewed, now)).toEqual([])
  })
})
