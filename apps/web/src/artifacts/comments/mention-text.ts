// The text of a comment while it is typed: people read `@Ana`, the engine stores `@[person:ID]`. The composer keeps the typed
// text and the list of mentions picked from the list; only a name that was picked (and is still in the text) becomes a token,
// so typing "@Ana" by hand never mentions anyone by accident.
import { MENTION_TOKEN } from "@zorel/comment-core"
import type { MentionTarget } from "./mention-targets"

export interface Picked {
  readonly kind: "person" | "agent"
  readonly id: string
  readonly name: string
}

/** A stored body as typed text plus the mentions it holds (`find` gives the name of an id). */
export function toDisplay(body: string, find: (kind: "person" | "agent", id: string) => { name: string }): { text: string; picked: Picked[] } {
  const picked: Picked[] = []
  const text = body.replace(MENTION_TOKEN, (_, kind: "person" | "agent", id: string) => {
    const name = find(kind, id).name
    if (!picked.some((p) => p.kind === kind && p.id === id)) picked.push({ kind, id, name })
    return `@${name}`
  })
  return { text, picked }
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** The typed text as a stored body: every picked `@Name` (a whole word) becomes its token. Longer names first, so "Ana Maria" wins over "Ana". */
export function toBody(text: string, picked: readonly Picked[]): string {
  return [...picked]
    .sort((a, b) => b.name.length - a.name.length)
    .reduce((out, p) => out.replace(new RegExp(`@${escapeRegex(p.name)}(?![\\p{L}\\p{N}_])`, "gu"), () => `@[${p.kind}:${p.id}]`), text)
}

/** The `@query` the caret is in (it starts the text or follows a space), or null. */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const match = /(^|\s)@([^\s@]*)$/.exec(before)
  return match ? { start: before.length - match[2]!.length - 1, query: match[2]! } : null
}

/** The targets whose name contains the query (case and accents ignored), the ones that start with it first. */
export function filterTargets(targets: readonly MentionTarget[], query: string): MentionTarget[] {
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  const q = fold(query)
  const hits = targets.filter((t) => fold(t.name).includes(q))
  return [...hits.filter((t) => fold(t.name).startsWith(q)), ...hits.filter((t) => !fold(t.name).startsWith(q))]
}

/** The text with `@query` at `start` replaced by `@Name ` and the caret after it. */
export function insertMention(text: string, start: number, caret: number, target: Pick<Picked, "name">): { text: string; caret: number } {
  const insert = `@${target.name} `
  return { text: text.slice(0, start) + insert + text.slice(caret), caret: start + insert.length }
}
