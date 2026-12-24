// What changed between a fact and the one it replaces, word by word, on the same diff the documents' versions use.
import { textDiff } from "@zorel/doc-core"

export interface DiffPart {
  kind: "same" | "add" | "del"
  text: string
}

// A word keeps its inner marks ("doesn't", "0.8.0", "DESIGN.md"); each other sign, and each run of spaces, stands alone.
const TOKENS = /[\p{L}\p{M}\p{N}_]+(?:[-.'’][\p{L}\p{M}\p{N}_]+)*|\s+|[^\p{L}\p{M}\p{N}_\s]/gu
const WORD = /[\p{L}\p{N}]/u
const wordsOf = (text: string) => (text.match(TOKENS) ?? []).map((token) => token.replace(/^\s+$/, " "))

/**
 * The current sentence in parts: "same" and "add" read in order are the new text, and "del" is what stood there before.
 * Null when less than half of the words stayed: the two are then read better one after the other.
 */
export function wordDiff(before: string, after: string): DiffPart[] | null {
  const rows = textDiff(wordsOf(before).join("\n"), wordsOf(after).join("\n"))
  const words = rows.filter((row) => WORD.test(row.text))
  const same = words.filter((row) => row.kind === "same").length
  if (4 * same < words.length + same) return null // 2 × same ÷ (words before + words after) < ½

  const parts: DiffPart[] = []
  const push = (kind: DiffPart["kind"], text: string) => {
    const last = parts.at(-1)
    if (text === "") return
    if (last?.kind === kind) last.text += text
    else parts.push({ kind, text })
  }
  let del = ""
  let add = ""
  let gap = "" // signs and spaces that stayed after a change: part of it when another change follows ("manhã, antes" → "tarde, depois")
  const close = () => {
    const core = add.trim()
    const at = add.indexOf(core)
    push("same", add.slice(0, at)) // a mark never starts or ends on a space
    if (del.trim() !== "") push("del", del)
    push("add", core)
    push("same", add.slice(at + core.length) + gap)
    del = add = gap = ""
  }
  for (const { kind, text } of rows) {
    if (kind === "same") {
      if (WORD.test(text)) {
        close()
        push("same", text)
      } else gap += text
      continue
    }
    if (del || add) {
      del += gap
      add += gap
    } else push("same", gap)
    gap = ""
    if (kind === "del") del += text
    else add += text
  }
  close()
  return parts
}
