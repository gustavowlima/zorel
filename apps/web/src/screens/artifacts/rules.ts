// The list's pure rules (spec 044): which type chip an artifact falls under, the owner filter, the counts, the list's
// flat rows (a heading, then its items). Lookup tables, no chains on the kind.
import type { ArtifactKind, ArtifactMeta, DateGroupKey } from "@zorel/client"
import { groupByDate } from "@zorel/client"

export const CHIPS = ["document", "sheet", "board", "image", "pdf", "file"] as const
export type Chip = (typeof CHIPS)[number]
/** html and diagram files are files to the person; the rest has a chip of its own. */
export const CHIP_OF: Readonly<Record<ArtifactKind, Chip>> = { document: "document", sheet: "sheet", board: "board", image: "image", pdf: "pdf", html: "file", diagram: "file", file: "file" }

export const OWNERS = ["all", "people", "agents"] as const
export type OwnerFilter = (typeof OWNERS)[number]
const OWNER_TEST: Readonly<Record<OwnerFilter, (a: ArtifactMeta) => boolean>> = { all: () => true, people: (a) => a.ownerType === "person", agents: (a) => a.ownerType === "agent" }

export interface Filters {
  chip: Chip | null
  owner: OwnerFilter
}

export const filterArtifacts = (items: readonly ArtifactMeta[], { chip, owner }: Filters) => items.filter((a) => OWNER_TEST[owner](a) && (chip === null || CHIP_OF[a.kind] === chip))

/** Counts for the chips, over what the owner filter already lets through (the chip's own filter is not applied to it). */
export const chipCounts = (items: readonly ArtifactMeta[], owner: OwnerFilter): Record<Chip, number> => {
  const counts = Object.fromEntries(CHIPS.map((chip) => [chip, 0])) as Record<Chip, number>
  for (const a of items) if (OWNER_TEST[owner](a)) counts[CHIP_OF[a.kind]]++
  return counts
}

export type Row = { type: "heading"; key: DateGroupKey } | { type: "item"; artifact: ArtifactMeta }
/** Date headings with their items under them, in one flat list (what the virtualised list walks). */
export const rowsOf = (items: readonly ArtifactMeta[], now?: number): Row[] =>
  groupByDate(items, now).flatMap((group) => [{ type: "heading" as const, key: group.key }, ...group.items.map((artifact) => ({ type: "item" as const, artifact }))])
