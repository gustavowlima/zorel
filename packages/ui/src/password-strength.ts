// How strong a NEW password looks, for guidance only: the server (apps/server/src/server-mode/passwords.ts) decides what is accepted.
// Pure and local: the password goes nowhere. Level 0 very weak, 1 weak, 2 good, 3 strong.

export type StrengthLevel = 0 | 1 | 2 | 3
export type StrengthHint = "longer" | "common" | "identity" | "patterns" | "mix" | "more"
export interface Strength {
  /** `undefined` when nothing is typed yet. */
  level?: StrengthLevel
  /** The one thing to improve; `undefined` at Strong. */
  hint?: StrengthHint
}

const COMMON = new Set([
  "password", "password1", "password123", "passw0rd", "12345678", "123456789", "1234567890", "qwerty", "qwertyuiop", "abc123", "iloveyou", "letmein",
  "welcome", "admin", "administrator", "changeme", "trustno1", "monkey", "dragon", "football", "baseball", "sunshine", "princess", "superman",
  "demo", "demo1234", "zorel", "senha", "senha123", "mudar123", "correct horse battery staple"
])
const ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm", "abcdefghijklmnopqrstuvwxyz", "0123456789", "9876543210", "zyxwvutsrqponmlkjihgfedcba"]

/** Where the run that starts at `i` ends: the same character, a step of one in the alphabet or digits, or along a keyboard row. */
function runEnd(c: string[], i: number): number {
  const a = c[i]!.codePointAt(0)!
  let j = i + 1
  if (c[j] === c[i]) {
    while (c[j] === c[i]) j++
    return j
  }
  const d = c[j] ? c[j]!.codePointAt(0)! - a : 0
  if (Math.abs(d) === 1) while (c[j] && c[j]!.codePointAt(0)! - c[j - 1]!.codePointAt(0)! === d) j++
  else while (c[j] && ROWS.some((r) => r.includes(c[j - 1]! + c[j]!))) j++
  return j
}

/** Length once runs ("aaaa", "1234", "abcd", "qwer") count only two characters: they add little. */
function effectiveLength(p: string): number {
  const c = [...p.toLowerCase()]
  let n = 0
  for (let i = 0; i < c.length; ) {
    const j = runEnd(c, i)
    n += j - i >= 3 ? 2 : 1
    i = j - i >= 3 ? j : i + 1
  }
  return n
}

const isCommon = (lower: string) => COMMON.has(lower) || COMMON.has(lower.replace(/[^a-z]+$/, ""))

/** Repeating a whole block adds no variety, even when the block mixes character classes. */
function isRepeated(characters: string[]): boolean {
  for (let period = 1; period * 2 <= characters.length; period++) {
    if (characters.every((character, i) => character === characters[i % period])) return true
  }
  return false
}

const foldIdentity = (value: string) => value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")

function identityParts(related: ReadonlyArray<string | undefined>): string[] {
  return related.flatMap((value) => {
    const local = foldIdentity(value ?? "").split("@")[0] ?? ""
    return [...local.split(/[^\p{L}\p{N}]+/u), local.replace(/[^\p{L}\p{N}]/gu, "")]
  }).filter((part) => part.length >= 4)
}

/** `related` contains the name and e-mail available alongside the new password. */
export function passwordStrength(password: string, related: ReadonlyArray<string | undefined> = []): Strength {
  if (!password) return {}
  const lower = password.toLowerCase()
  const common = isCommon(lower)
  const compact = foldIdentity(password).replace(/[^\p{L}\p{N}]/gu, "")
  const identity = identityParts(related).some((part) => compact.includes(part))
  const repeated = isRepeated([...lower])
  const eff = effectiveLength(password)
  const classes = [/\p{Ll}/u, /[\p{Lu}\p{Lt}]/u, /[\p{Lm}\p{Lo}]/u, /\p{N}/u, /[^\p{L}\p{N}\p{M}]/u]
    .filter((rule) => rule.test(password)).length

  let level: StrengthLevel
  if (common && eff >= 5 && password.length >= 8) level = 1
  else if (eff < 8) level = 0
  else if (password.length < 12 || common || identity || repeated) level = 1
  else if (classes <= 1) level = eff >= 16 ? 2 : 1
  else if (classes === 2) level = eff >= 16 ? 3 : 2
  else level = eff >= 14 ? 3 : 2

  if (level === 3) return { level }
  const hint: StrengthHint = common ? "common" : identity ? "identity" : password.length < 12 ? "longer" : repeated || eff < password.length - 2 ? "patterns" : classes < 2 ? "mix" : "more"
  return { level, hint }
}
