// The share dialog's pure part: the draft of rows and levels, and the errors the engine answers with, in words.
import type { ArtifactShare } from "@zorel/client"
import { Ban, Eye, CommentIcon, Pencil, type ZIcon } from "@zorel/icons"
import { m } from "./messages"

export type Level = "none" | "view" | "comment" | "edit"
export type Row = ArtifactShare["rows"][number]

export const LEVELS = ["none", "view", "comment", "edit"] as const satisfies readonly Level[]
const LABEL: Readonly<Record<Level, "levelNone" | "levelView" | "levelComment" | "levelEdit">> = { none: "levelNone", view: "levelView", comment: "levelComment", edit: "levelEdit" }
const ICON: Readonly<Record<Level, ZIcon>> = { none: Ban, view: Eye, comment: CommentIcon, edit: Pencil }
export const levelOptions = () => LEVELS.map((id) => ({ id, label: m(LABEL[id]), icon: ICON[id] }))
/** Rows without a level (a person set to "no access") leave the list. */
export const withRow = (rows: readonly Row[], row: Pick<Row, "subject" | "id">, level: Level): Row[] => {
  const rest = rows.filter((r) => !(r.subject === row.subject && r.id === row.id))
  return level === "none" ? rest : [...rest, { subject: row.subject, id: row.id, level }]
}
export const sameShare = (a: ArtifactShare, b: ArtifactShare) => a.workspace === b.workspace && a.agents === b.agents && a.rows.length === b.rows.length && a.rows.every((r) => b.rows.some((o) => o.subject === r.subject && o.id === r.id && o.level === r.level))

const WORDS: Readonly<Record<string, "shareForbidden" | "shareInvalid">> = { "artifact.sharing_forbidden": "shareForbidden", "artifact.access_invalid": "shareInvalid" }
/** The engine's typed error tag (it travels in the error's message or name) as a sentence; anything else is the generic one. */
export const shareError = (error: unknown): string => {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error)
  const tag = Object.keys(WORDS).find((key) => text.includes(key))
  return tag ? m(WORDS[tag]!) : m("shareFailed")
}
