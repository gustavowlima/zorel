// A unified patch as numbered lines (apps/desktop/src/ui/diff.rs) and the review comment a picked range becomes
// (side.rs › comment_paragraph).
import { t } from "@zorel/i18n"

export type DiffKind = "context" | "added" | "removed" | "hunk"
export interface DiffLine {
  kind: DiffKind
  old: number | null
  new: number | null
  text: string
}

/** A patch's lines with their numbers (file headers and "\ No newline" notes dropped). */
export function parseDiff(patch: string): DiffLine[] {
  const out: DiffLine[] = []
  let old = 0
  let now = 0
  let inHunk = false
  for (const raw of patch.split("\n")) {
    if (raw.startsWith("@@")) {
      // "@@ -12,7 +12,9 @@ fn x()": where each side starts.
      const [from, to] = raw.slice(2).trim().split(/\s+/)
      const start = (part: string | undefined, sign: string) => {
        const n = Number.parseInt(part?.startsWith(sign) ? (part.slice(1).split(",")[0] ?? "") : "", 10)
        return Number.isNaN(n) ? 1 : n
      }
      old = start(from, "-")
      now = start(to, "+")
      inHunk = true
      out.push({ kind: "hunk", old: null, new: null, text: raw })
      continue
    }
    if (!inHunk || raw.startsWith("\\")) continue // the headers before the first hunk, and "\ No newline at end of file"
    const mark = raw[0]
    const kind: DiffKind = mark === "+" ? "added" : mark === "-" ? "removed" : "context"
    const text = mark === "+" || mark === "-" || mark === " " ? raw.slice(1) : raw
    out.push({ kind, old: kind === "added" ? null : old, new: kind === "removed" ? null : now, text })
    if (kind !== "added") old++
    if (kind !== "removed") now++
  }
  // split("\n") leaves one empty trailing entry when the patch ends with a newline.
  if (patch.endsWith("\n") && out.at(-1)?.kind === "context" && out.at(-1)?.text === "") out.pop()
  return out
}

/** The lines as one whole patch of `path`: each part's counts are taken from its lines (a long diff arrives cut, with counts that no longer match). */
export function patchOf(path: string, lines: readonly DiffLine[]): string {
  const MARK = { added: "+", removed: "-", context: " " }
  const parts: Array<{ from: number; to: number; tail: string; body: string[]; old: number; new: number }> = []
  for (const line of lines) {
    const part = parts.at(-1)
    if (line.kind === "hunk") {
      const [, from, to, tail] = /^@@ -(\d+)\S* \+(\d+)\S* @@(.*)$/.exec(line.text) ?? []
      parts.push({ from: Number(from ?? 1), to: Number(to ?? 1), tail: tail ?? "", body: [], old: 0, new: 0 })
    } else if (part) {
      part.body.push(MARK[line.kind] + line.text)
      if (line.kind !== "added") part.old++
      if (line.kind !== "removed") part.new++
    }
  }
  return [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, ...parts.flatMap((p) => [`@@ -${p.from},${p.old} +${p.to},${p.new} @@${p.tail}`, ...p.body]), ""].join("\n")
}

/** Where line `n` of the old or new file is in the diff (-1: not in it). */
export const lineAt = (lines: readonly DiffLine[], n: number, side: "deletions" | "additions" | undefined) =>
  lines.findIndex((line) => (side === "deletions" ? line.kind !== "added" && line.old === n : line.new === n))

/**
 * The comment's paragraph for the message box: the file, the picked lines' numbers on the side the pick ends on (old for
 * a removed line, else new), and the text. `to` is the line the drag ended on. Null when the lines have no number there.
 */
export function commentParagraph(path: string, lines: readonly DiffLine[], from: number, to: number, text: string): string | null {
  const end = lines[to]
  if (!end) return null
  const oldSide = end.kind === "removed"
  const picked = lines.slice(Math.min(from, to), Math.max(from, to) + 1)
  const numbers = picked.map((line) => (oldSide ? line.old : line.new)).filter((n): n is number => n !== null)
  const first = numbers[0]
  const last = numbers.at(-1)
  if (first === undefined || last === undefined) return null
  const span = first === last ? t("diff.line", { n: first }) : t("diff.lines", { from: first, to: last })
  return t("diff.commentRef", { path, lines: span, side: oldSide ? t("diff.old") : t("diff.new"), text })
}
