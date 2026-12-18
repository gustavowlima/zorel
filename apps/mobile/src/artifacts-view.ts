// What the phone shows of an artifact, as pure functions: the list grouped by day and how each kind opens (the text of a
// sheet and of a board comes from `sheetPreview` and `boardTexts` of the cores). Lookup tables by kind, never a chain on it.
import type { ArtifactKind, ArtifactMeta } from "@zorel/contracts/artifacts"

export type ArtifactGroup = "today" | "week" | "older"
const DAY = 86_400_000

/** Newest first: today, the last 7 days, older; empty groups left out. Local days. */
export function artifactGroups(items: ReadonlyArray<ArtifactMeta>, now = Date.now()): Array<{ key: ArtifactGroup; items: ArtifactMeta[] }> {
  const start = new Date(now).setHours(0, 0, 0, 0)
  const keyOf = (at: number): ArtifactGroup => (at >= start ? "today" : at >= start - 6 * DAY ? "week" : "older")
  const sorted = items.filter((a) => a.trashedAt === null).sort((a, b) => b.updatedAt - a.updatedAt)
  return (["today", "week", "older"] as const).flatMap((key) => {
    const group = sorted.filter((a) => keyOf(a.updatedAt) === key)
    return group.length ? [{ key, items: group }] : []
  })
}

/** How each kind opens on the phone. */
export type Viewer = "markdown" | "sheet" | "board" | "image" | "computer"
export const VIEWER_OF: Readonly<Record<ArtifactKind, Viewer>> = {
  document: "markdown", sheet: "sheet", board: "board", table: "computer", image: "image", pdf: "computer", html: "computer", diagram: "computer", file: "computer"
}
