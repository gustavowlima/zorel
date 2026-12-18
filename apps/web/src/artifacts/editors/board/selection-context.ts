// What "Pedir ao agente" sends for a selection on the board: the aliases an agent reads in its outline (n1, f2...), a label
// and the text of what is selected. Pure; valid for the version the person is looking at.
import { aliasesOf, type Board } from "@zorel/board-core"
import type { ArtifactMeta, SelectionContext } from "@zorel/client"
import { m } from "./messages"

const MAX_EXCERPT = 4000

export function selectionContext(artifact: ArtifactMeta, board: Board, ids: readonly string[]): SelectionContext | null {
  const picked = board.elements.filter((e) => ids.includes(e.id))
  if (!picked.length) return null
  const alias = aliasesOf(board).toAlias
  const one = picked.length === 1 ? picked[0]! : null
  const excerpt = picked.map((e) => e.text).filter(Boolean).join("\n").slice(0, MAX_EXCERPT)
  return {
    artifactId: artifact.id,
    kind: "board",
    version: artifact.currentVersion,
    label: (one ? `${m(`type:${one.type}` as "type:note")}${one.text ? ` "${one.text.replace(/\s+/g, " ").slice(0, 60)}"` : ""}` : m("selMany", { count: picked.length })).slice(0, 200),
    target: picked.flatMap((e) => alias.get(e.id) ?? []).join(" ").slice(0, 500),
    ...(excerpt ? { excerpt } : {})
  }
}
