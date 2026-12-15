// What a live field says (`{{updatedAt}}` in a document): from the artifact's facts. The editor draws it; an old version shown
// through the viewers is filled with the facts of that version.
import { FIELD_KINDS, type FieldKind } from "@zorel/doc-core"
import { formatDate, formatTime } from "@zorel/i18n"
import type { ArtifactFacts } from "./types"

/** What a field says now, or undefined when this artifact does not have that value. */
export const fieldText = (kind: FieldKind, facts: ArtifactFacts, now = Date.now()): string | undefined => {
  const at = { updatedAt: facts.updatedAt, createdAt: facts.createdAt, today: now }[kind as "updatedAt" | "createdAt" | "today"]
  // The update moment carries the time, so a save shows in the chip.
  const when = (ms: number) => (kind === "updatedAt" ? `${formatDate(ms)} ${formatTime(ms)}` : formatDate(ms))
  return kind === "creator" ? facts.creator : kind === "lastEditor" ? facts.lastEditor : at === undefined ? undefined : when(at)
}

const TOKEN = new RegExp(`(\\\\)?\\{\\{(${FIELD_KINDS.join("|")})\\}\\}`, "g")

/** Markdown with each unescaped `{{kind}}` replaced by its text (a token with no value stays as written). */
export const fillFields = (markdown: string, facts: ArtifactFacts): string =>
  markdown.replace(TOKEN, (all, escaped: string | undefined, kind: FieldKind) => (escaped ? all.slice(1) : (fieldText(kind, facts) ?? all)))
