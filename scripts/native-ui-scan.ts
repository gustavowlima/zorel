// The native UI ratchet's scanner (scripts/check-native-ui.ts runs it; scripts/native-ui-scan.test.ts proves it).
// It reads Rust source with its comments and strings blanked out, then lists every size written by hand:
// - `px(...)`, `rems(...)` and `Pixels(...)` unless the argument is one scale constant (space::, tokens::, layout::,
//   face::, icon::, with or without a crate:: path), as is, negated, or times or over a whole number
//   ("space::X3", "-space::X1", "tokens::ROW_H / 2."). Anything else counts: a literal, a local constant, a sum, a sum
//   that starts with a scale ("space::X3 + 13."), a fraction of one ("tokens::ROW_H * 1.7"), a suffix like 13.0_f32;
// - gpui's fixed utilities (`.p_3()`, `.w_6()`, `.text_xs()`, `.rounded_lg()`, `.border_2()`…): sizes from gpui's own
//   scale, not ours (zero, `_px` and the 1 px border are the hairline, not a size);
// - `.size(...)` with a number or a constant that isn't a scale's (`.size(16.)`, `.size(ODD)`), a face or an icon sized
//   by hand. A variable (`.size(face)`) or an enum (`.size(Size::Sm)`) isn't a size written here;
// - `.text_size(...)` whose element doesn't set `.line_height(...)` too, even on a scale
//   (`.text_size(px(tokens::TEXT_SMALL))`): a text size comes with its leading, as type_step / type_size do;
// - any other `.text_size(...)` outside ui/type_scale.rs, even on a scale with its leading: text takes a type step
//   (`type_step`, `type_size`, `type_size_zoomed`), so a role can't drift off the six steps by hand (DESIGN.md › Type roles).
// Each one is kept as its text ("px(13.)", ".p_3()"), so paying one and writing another in the same file still shows.
// The scales' own numbers (`pub const` in ui/space.rs, layout.rs, face.rs, icon.rs) are a reviewed list of their own:
// see scaleConstants.

/** Blank out comments, strings and char literals (same length, newlines kept), so `//` inside a string is no comment
 * and a size inside a string or a comment never counts. */
export function code(src: string): string {
  const out = src.split("")
  const blank = (from: number, to: number) => {
    for (let k = from; k < to; k++) if (out[k] !== "\n") out[k] = " "
  }
  let i = 0
  while (i < src.length) {
    const c = src[i]!
    const next = src[i + 1]
    if (c === "/" && next === "/") {
      const end = src.indexOf("\n", i)
      const stop = end < 0 ? src.length : end
      blank(i, stop)
      i = stop
    } else if (c === "/" && next === "*") {
      // Rust block comments nest.
      let depth = 1
      let j = i + 2
      while (j < src.length && depth > 0) {
        if (src[j] === "/" && src[j + 1] === "*") (depth++, (j += 2))
        else if (src[j] === "*" && src[j + 1] === "/") (depth--, (j += 2))
        else j++
      }
      blank(i, j)
      i = j
    } else if (c === "r" && (next === '"' || next === "#") && !/[\w]/.test(src[i - 1] ?? "")) {
      // A raw string: r"…", r#"…"#.
      const m = /^r(#*)"/.exec(src.slice(i))
      if (!m) {
        i++
        continue
      }
      const close = `"${m[1]}`
      const end = src.indexOf(close, i + m[0].length)
      const stop = end < 0 ? src.length : end + close.length
      blank(i + 1, stop)
      i = stop
    } else if (c === '"') {
      let j = i + 1
      while (j < src.length && src[j] !== '"') j += src[j] === "\\" ? 2 : 1
      blank(i + 1, j)
      i = j + 1
    } else if (c === "'") {
      // A char literal ('x', '\n', '\u{1F600}'), not a lifetime ('a).
      const m = /^'(?:\\(?:u\{[0-9a-fA-F]+\}|.)|[^\\'\n])'/.exec(src.slice(i))
      if (m) {
        blank(i + 1, i + m[0].length - 1)
        i += m[0].length
      } else i++
    } else i++
  }
  return out.join("")
}

const SCALE_PATH = String.raw`(?:crate::(?:theme::|ui::)?)?(?:space|tokens|layout|face|icon)::[A-Z][A-Z0-9_]*`
// One scale constant, as is, negated, or times or over a whole number (2., 2.0, 2_f32).
const ON_SCALE = new RegExp(String.raw`^-?\s*${SCALE_PATH}(?:\s*[*/]\s*\d+(?:\.0*)?(?:_?f32)?)?$`)
// A constant (SCREAMING_CASE, maybe behind a module path): a size when it's an argument of .size().
const CONSTANT = /^(?:[a-z_][a-z0-9_]*::)*[A-Z][A-Z0-9_]+$/
const UTILITY =
  /\.(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|w|h|size|gap|gap_x|gap_y|min_w|min_h|max_w|max_h|top|bottom|left|right|inset)_(?:\d+(?:p5)?|\d+_\d+)\(\)|\.text_(?:xs|sm|base|lg|xl|2xl|3xl|4xl)\(\)|\.rounded_(?:xs|sm|md|lg|xl|2xl|3xl)\(\)|\.border(?:_[tblrxy])?_(?:[2-9]|\d{2,})\(\)/g
const ZERO_OR_HAIRLINE = /_(?:0|px)\(\)$/

/** The argument of the call whose "(" ends at `open`, up to its balanced ")". */
function argument(text: string, open: number): string {
  let depth = 1
  let j = open
  while (j < text.length && depth > 0) {
    if (text[j] === "(") depth++
    else if (text[j] === ")") depth--
    j++
  }
  return text.slice(open, j - 1).replace(/\s+/g, " ").trim()
}

/** The element chain around `at`: back to the bracket, `;` or `,` that opens it, on to the one that closes it. */
function chainAround(text: string, at: number): string {
  let depth = 0
  let s = at
  for (; s > 0; s--) {
    const c = text[s - 1]!
    if (")]}".includes(c)) depth++
    else if ("([{".includes(c)) {
      if (depth === 0) break
      depth--
    } else if ((c === ";" || c === ",") && depth === 0) break
  }
  depth = 0
  let e = at
  for (; e < text.length; e++) {
    const c = text[e]!
    if ("([{".includes(c)) depth++
    else if (")]}".includes(c)) {
      if (depth === 0) break
      depth--
    } else if ((c === ";" || c === ",") && depth === 0) break
  }
  return text.slice(s, e)
}

/** Whether a chain calls `method` on itself, not inside a nested element (`.child(div().line_height(…))`). */
function callsOnItself(chain: string, method: string): boolean {
  let depth = 0
  for (let i = 0; i < chain.length; i++) {
    const c = chain[i]!
    if ("([{".includes(c)) depth++
    else if (")]}".includes(c)) depth--
    else if (depth === 0 && chain.startsWith(method, i)) return true
  }
  return false
}

/** The key of a text size set without its leading. */
const NO_LEADING = " without line_height"

/** The one file that sets a text size itself: the type steps. */
export const TYPE_SCALE_FILE = "src/ui/type_scale.rs"

export interface Hit {
  readonly key: string
  readonly line: number
}

/** Every size written by hand in one file's (blanked) code; `file` (relative to apps/desktop) exempts the type steps'
 * own text sizes. */
export function hits(src: string, file = ""): Hit[] {
  const text = code(src)
  const lineAt = (at: number) => text.slice(0, at).split("\n").length
  const found: Hit[] = []
  // px( / rems( / Pixels( with their whole argument (balanced parentheses).
  // Not the `.px(...)` method (horizontal padding): its argument is matched on its own.
  for (const m of text.matchAll(/(?<![.\w])(px|rems|Pixels)\(/g)) {
    const arg = argument(text, m.index! + m[0].length)
    if (ON_SCALE.test(arg)) continue
    found.push({ key: `${m[1]}(${arg})`, line: lineAt(m.index!) })
  }
  for (const m of text.matchAll(UTILITY)) {
    if (ZERO_OR_HAIRLINE.test(m[0])) continue
    found.push({ key: m[0], line: lineAt(m.index!) })
  }
  // .size( with a number, or a constant that isn't a scale's (px(...) inside is counted above).
  for (const m of text.matchAll(/\.size\(/g)) {
    const arg = argument(text, m.index! + m[0].length)
    const handWritten = /^-?\s*\d/.test(arg) || (CONSTANT.test(arg) && !ON_SCALE.test(arg))
    if (handWritten) found.push({ key: `.size(${arg})`, line: lineAt(m.index!) })
  }
  // .text_size( outside the type steps: without .line_height( on the same element, or raw beside it.
  for (const m of text.matchAll(/\.text_size\(/g)) {
    const leading = callsOnItself(chainAround(text, m.index!), ".line_height(")
    if (leading && file === TYPE_SCALE_FILE) continue
    const arg = argument(text, m.index! + m[0].length)
    found.push({ key: `.text_size(${arg})${leading ? "" : NO_LEADING}`, line: lineAt(m.index!) })
  }
  return found
}

export type Counts = Record<string, Record<string, number>> // file → hand-written size → how many

export function count(files: Record<string, string>): Counts {
  const out: Counts = {}
  for (const [file, src] of Object.entries(files)) {
    for (const h of hits(src, file)) {
      const f = (out[file] ??= {})
      f[h.key] = (f[h.key] ?? 0) + 1
    }
  }
  return sorted(out)
}

export const sorted = (c: Counts): Counts =>
  Object.fromEntries(
    Object.keys(c)
      .sort()
      .map((f) => [f, Object.fromEntries(Object.entries(c[f]!).sort(([a], [b]) => a.localeCompare(b)))])
  )

export interface Change {
  readonly file: string
  readonly key: string
  readonly was: number
  readonly is: number
}

/** Every difference with the baseline: `worse` (a new one, or more of one) fails; `better` (paid) also fails until
 * `--update` locks it in, so the room it frees can't be spent again later. */
export function compare(base: Counts, now: Counts): { worse: Change[]; better: Change[] } {
  const worse: Change[] = []
  const better: Change[] = []
  for (const file of new Set([...Object.keys(base), ...Object.keys(now)])) {
    for (const key of new Set([...Object.keys(base[file] ?? {}), ...Object.keys(now[file] ?? {})])) {
      const was = base[file]?.[key] ?? 0
      const is = now[file]?.[key] ?? 0
      if (is > was) worse.push({ file, key, was, is })
      else if (is < was) better.push({ file, key, was, is })
    }
  }
  return { worse, better }
}

// ---------- the scales' own numbers ----------

/** The files that define the scales (theme/tokens.rs holds the token values: the source, not a use). */
export const SCALE_FILES = ["src/ui/space.rs", "src/ui/layout.rs", "src/ui/face.rs", "src/ui/icon.rs"] as const

export type Scales = Record<string, Record<string, string>> // scale file → constant → its value as written

/** Every `pub const NAME: <type> = <value>;` of a scale file whose value has a number of its own (a new step, not
 * another scale's name like `space::X5`). A new or changed one waits for review in apps/desktop/ui-scales.json, so a
 * hand-written size can't hide as a "scale" (`pub const ODD: f32 = 13.;` used as `layout::ODD`). */
export function scaleConstants(src: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of code(src).matchAll(/\bpub\s+const\s+([A-Z][A-Z0-9_]*)\s*:\s*[\w:]+\s*=\s*([^;]+);/g)) {
    const value = m[2]!.replace(/\s+/g, " ").trim()
    if (/(?<![\w.])\d/.test(value)) out[m[1]!] = value
  }
  return out
}

/** Every difference between the reviewed scales and today's: new, changed or gone (all wait for a review). */
export function compareScales(reviewed: Scales, now: Scales): string[] {
  const out: string[] = []
  for (const file of new Set([...Object.keys(reviewed), ...Object.keys(now)])) {
    for (const name of new Set([...Object.keys(reviewed[file] ?? {}), ...Object.keys(now[file] ?? {})])) {
      const was = reviewed[file]?.[name]
      const is = now[file]?.[name]
      if (was === is) continue
      out.push(`  ${file}: ${name} ${was === undefined ? "nova" : was} → ${is === undefined ? "removida" : is}`)
    }
  }
  return out
}
