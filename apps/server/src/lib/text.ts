// Pure text helpers: normalized keys, near-duplicate names and FTS queries (no database).
// "Prefere PRs pequenos." and "prefere prs pequenos" are the same memory.
export const normalize = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()
// "Copywriter Sênior" → "copywriter-senior": what `@` calls an agent or a team by.
export const handleFromName = (name: string) => normalize(name).replace(/ /g, "-")

// The same fact said with other small words: normalized words in order, without articles and possessives, without a
// leading subject ("The user uses…" is "Uses…"), and a final -s off words of 4+ letters ("Fridays", "runs"). Order,
// numbers and negations stay, so "TypeScript over JavaScript", "port 8081" and "never deploys" keep their own key.
const SMALL_WORDS = new Set("the a an their his her my its o os as um uma meu minha seu sua".split(" "))
const SUBJECTS = new Set(["user", "person", "pessoa", "usuario"])
export const canonical = (t: string) => {
  const w = normalize(t).split(" ").filter((x) => x && !SMALL_WORDS.has(x))
  return (SUBJECTS.has(w[0] ?? "") ? w.slice(1) : w).map((x) => (x.length >= 4 && x.endsWith("s") ? x.slice(0, -1) : x)).join(" ")
}

// Words too common to find anything (English and Portuguese, after normalize): matching them ranks noise.
export const STOPWORDS = new Set(
  "the and you for with that this are was were not but have has had what from can your our they them then than there here will would should could about into just also its ".concat(
    "que para com uma por mais nao isso esse essa este esta ele ela eles elas dos das nos nas foi ser tem como mas seu sua meu minha voce aqui ali pra pelo pela sobre quando onde"
  ).split(" ")
)
// Two spellings of one name: one holds the other whole ("vercel" in "vercel com"), or their letter pairs mostly match
// (Dice ≥ 0.8: "versel" / "vercel"). Short names must match exactly.
export function sameName(a: string, b: string): boolean {
  if (a === b) return true
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  if (short.length < 4) return false
  if (` ${long} `.includes(` ${short} `)) return true
  return dice(a, b) >= 0.8
}
const dice = (a: string, b: string) => {
  const pairs = (t: string) => new Set(Array.from({ length: t.length - 1 }, (_, i) => t.slice(i, i + 2)))
  const x = pairs(a)
  const y = pairs(b)
  return (2 * [...x].filter((p) => y.has(p)).length) / (x.size + y.size || 1)
}
// Two points of one map that are the same thing, for the sleep to merge: one was given the other's name, or a plural
// ("deploys" / "deploy"). Never a close spelling: "react" / "preact" and "python 2" / "python 3" look alike and aren't,
// and a merge can't be undone. Stricter than sameName: "memory" and "memory map" stay two.
export function twins(a: { normalized: string; aliases: ReadonlyArray<string> }, b: { normalized: string; aliases: ReadonlyArray<string> }): boolean {
  const [x, y] = [a.normalized, b.normalized]
  if (a.aliases.includes(y) || b.aliases.includes(x)) return true
  return x.replace(/s$/, "") === y.replace(/s$/, "") && Math.min(x.length, y.length) >= 4
}

// An FTS5 query from free text: each word of 3+ letters that isn't a stopword, as a prefix, any of them.
export const ftsQuery = (text: string) =>
  normalize(text)
    .split(" ")
    .filter((t) => t.length > 2 && !STOPWORDS.has(t))
    .map((t) => `"${t}"*`)
    .join(" OR ")

/** Where to cut `text` so no emoji is left in half: `at`, or one before it. Half of one (a lone surrogate) is refused by JSON readers, the providers' too. */
export const cutAt = (text: string, at: number): number => (at > 0 && at < text.length && /[\uDC00-\uDFFF]/.test(text[at]!) && /[\uD800-\uDBFF]/.test(text[at - 1]!) ? at - 1 : at)
/** The first `max` characters, never half an emoji at the end. */
export const firstOf = (text: string, max: number): string => text.slice(0, cutAt(text, max))
