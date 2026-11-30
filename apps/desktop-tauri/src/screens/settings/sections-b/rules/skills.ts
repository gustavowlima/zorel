// Settings › Skills: Zorel's own skills (memories of kind "skill") and the SKILL.md files on this computer. Ported from
// apps/desktop/src/screens/settings/{skills,skill_edit}.rs.
import type { FileSkill, Memory } from "../types"

/** A list longer than this gets the search field. */
export const SEARCH_FROM = 8

/** A skill's title; one without a title shows the first line of its steps. */
export const titleOf = (m: Pick<Memory, "title" | "text">): string => (m.title === "" ? (m.text.split("\n")[0] ?? "") : m.title)

/** A SKILL.md without its YAML front matter (name and description already show above it). */
export function stripFrontMatter(text: string): string {
  if (!text.startsWith("---")) return text
  const end = text.indexOf("\n---", 3)
  return end < 0 ? text : text.slice(end + 4).replace(/^[\r\n]+/, "")
}

interface SkillLists {
  /** Zorel's skills in use (what agents learn is kept at once: pending ones are not listed). */
  active: Memory[]
  archived: Memory[]
  files: FileSkill[]
}

/** The three lists the section shows, narrowed by the search (case-insensitive, over title and steps, or name, description and plugin). */
export function skillLists(memories: readonly Memory[], files: readonly FileSkill[], query: string): SkillLists {
  const q = query.trim().toLowerCase()
  const skills = memories.filter((m) => m.kind === "skill")
  const fits = (m: Memory) => q === "" || `${titleOf(m)} ${m.text}`.toLowerCase().includes(q)
  return {
    active: skills.filter((m) => m.state === "active" && fits(m)),
    archived: skills.filter((m) => m.state === "forgotten" && fits(m)),
    files: files.filter((f) => q === "" || `${f.name} ${f.description} ${f.plugin ?? ""}`.toLowerCase().includes(q))
  }
}

export type DiffKind = "context" | "removed" | "added"
export interface DiffLine {
  kind: DiffKind
  old: number | undefined
  new: number | undefined
  text: string
}

// Rust's `str::lines`: no empty last line after a final newline, and "\r\n" ends a line too.
const linesOf = (text: string): string[] => (text === "" ? [] : text.replace(/\r?\n$/, "").split(/\r?\n/))

/** The lines of a change from `before` to `after`: the lines both keep, the ones that went and the ones that came,
 *  each with its number in the old text and in the new (the web's LineDiff). */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = linesOf(before)
  const b = linesOf(after)
  const n = a.length
  const m = b.length
  // The longest common run from each pair of positions to the end, read back from the start.
  const run: number[][] = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      run[i]![j] = a[i] === b[j] ? run[i + 1]![j + 1]! + 1 : Math.max(run[i + 1]![j]!, run[i]![j + 1]!)
    }
  }
  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ kind: "context", old: i + 1, new: j + 1, text: a[i]! })
      i++
      j++
    } else if (run[i + 1]![j]! >= run[i]![j + 1]!) {
      out.push({ kind: "removed", old: i + 1, new: undefined, text: a[i]! })
      i++
    } else {
      out.push({ kind: "added", old: undefined, new: j + 1, text: b[j]! })
      j++
    }
  }
  for (; i < n; i++) out.push({ kind: "removed", old: i + 1, new: undefined, text: a[i]! })
  for (; j < m; j++) out.push({ kind: "added", old: undefined, new: j + 1, text: b[j]! })
  return out
}

/** The summary line of the file skills: how many are in use and how many are out of use. */
export const fileCounts = (files: readonly FileSkill[]): { used: number; off: number } => {
  const used = files.filter((f) => f.enabled).length
  return { used, off: files.length - used }
}

/** The scope in words: "project:<id>" and "agent:<id>" name what they hold; anything else is every chat. */
export function scopeParts(scope: string): { kind: "user" | "project" | "agent"; id: string } {
  const [kind, id] = scope.split(/:(.*)/s)
  return kind === "project" || kind === "agent" ? { kind, id: id ?? "" } : { kind: "user", id: "" }
}
