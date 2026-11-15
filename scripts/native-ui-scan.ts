// The native UI ratchet's scanner (scripts/check-native-ui.ts runs it; scripts/native-ui-scan.test.ts proves it).
// It reads Rust source with its comments and strings blanked out, then lists every size written by hand:
// - `px(...)` / `rems(...)` whose argument doesn't start with a scale (space::, tokens::, layout::, face::, icon::,
//   with or without a crate:: path): a literal, a local constant, a sum, a suffix like 13.0_f32 all count;
// - gpui's fixed utilities (`.p_3()`, `.w_6()`, `.text_xs()`, `.rounded_lg()`…): sizes from gpui's own scale, not ours;
// - `.size(<number>)` (a face or an icon sized by hand).
// Each one is kept as its text ("px(13.)", ".p_3()"), so paying one and writing another in the same file still shows.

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

const SCALE = /^\s*(?:crate::(?:theme::|ui::)?)?(?:space|tokens|layout|face|icon)::/
const UTILITY =
  /\.(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|w|h|size|gap|gap_x|gap_y|min_w|min_h|max_w|max_h|top|bottom|left|right|inset)_(?:\d+(?:p5)?|\d+_\d+)\(\)|\.text_(?:xs|sm|base|lg|xl|2xl|3xl|4xl)\(\)|\.rounded_(?:xs|sm|md|lg|xl|2xl|3xl)\(\)/g
const ZERO_OR_HAIRLINE = /_(?:0|px)\(\)$/

export interface Hit {
  readonly key: string
  readonly line: number
}

/** Every size written by hand in one file's (blanked) code. */
export function hits(src: string): Hit[] {
  const text = code(src)
  const lineAt = (at: number) => text.slice(0, at).split("\n").length
  const found: Hit[] = []
  // px( / rems( with their whole argument (balanced parentheses).
  for (const m of text.matchAll(/\b(px|rems)\(/g)) {
    const open = m.index! + m[0].length
    let depth = 1
    let j = open
    while (j < text.length && depth > 0) {
      if (text[j] === "(") depth++
      else if (text[j] === ")") depth--
      j++
    }
    const arg = text.slice(open, j - 1)
    if (SCALE.test(arg)) continue
    found.push({ key: `${m[1]}(${arg.replace(/\s+/g, " ").trim()})`, line: lineAt(m.index!) })
  }
  for (const m of text.matchAll(UTILITY)) {
    if (ZERO_OR_HAIRLINE.test(m[0])) continue
    found.push({ key: m[0], line: lineAt(m.index!) })
  }
  for (const m of text.matchAll(/\.size\(\s*(-?\d+(?:\.\d*)?(?:_?f32)?)\s*\)/g)) {
    found.push({ key: `.size(${m[1]})`, line: lineAt(m.index!) })
  }
  return found
}

export type Counts = Record<string, Record<string, number>> // file → hand-written size → how many

export function count(files: Record<string, string>): Counts {
  const out: Counts = {}
  for (const [file, src] of Object.entries(files)) {
    for (const h of hits(src)) {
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
