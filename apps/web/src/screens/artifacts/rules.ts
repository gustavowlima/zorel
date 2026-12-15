// The list's pure rules (spec 044): which type chip an artifact falls under, the owner filter, the counts, the list's
// flat rows (a heading, then its items). Lookup tables, no chains on the kind.
import type { ArtifactFolder, ArtifactKind, ArtifactMeta, DateGroupKey } from "@zorel/client"
import { groupByDate } from "@zorel/client"

/** A folder is a type like the others ("Pasta"): it lists with the artifacts and has its own chip. */
export const CHIPS = ["folder", "document", "sheet", "board", "image", "pdf", "file"] as const
export type Chip = (typeof CHIPS)[number]
/** html and diagram files are files to the person; the rest has a chip of its own. */
export const CHIP_OF: Readonly<Record<ArtifactKind, Chip>> = { document: "document", sheet: "sheet", board: "board", table: "document", image: "image", pdf: "pdf", html: "file", diagram: "file", file: "file" }

/** One line of the listing: an artifact or a folder, ordered and grouped together. */
export type Entry = { type: "artifact"; artifact: ArtifactMeta } | { type: "folder"; folder: ArtifactFolder }
export const entriesOf = (artifacts: readonly ArtifactMeta[], folders: readonly ArtifactFolder[]): Entry[] => [
  ...folders.map((folder) => ({ type: "folder" as const, folder })),
  ...artifacts.map((artifact) => ({ type: "artifact" as const, artifact }))
]

interface Facts { chip: Chip; person: boolean; agent: boolean; owned: boolean; name: string; createdAt: number; updatedAt: number }
const FACTS: { readonly [T in Entry["type"]]: (e: Extract<Entry, { type: T }>) => Facts } = {
  artifact: ({ artifact: a }) => ({ chip: CHIP_OF[a.kind], person: a.ownerType === "person", agent: a.ownerType === "agent", owned: a.parentId !== undefined, name: a.title, createdAt: a.createdAt, updatedAt: a.updatedAt }),
  folder: ({ folder: f }) => ({ chip: "folder", person: true, agent: false, owned: false, name: f.name, createdAt: f.createdAt, updatedAt: f.updatedAt })
}
export const factsOf = (e: Entry): Facts => (FACTS[e.type] as (e: Entry) => Facts)(e)
/** The key of an entry in a list. */
export const entryId = (e: Entry) => (e.type === "folder" ? e.folder.id : e.artifact.id)
/** The time the date groups use. */
export const entryTime = (e: Entry) => factsOf(e).updatedAt

export const OWNERS = ["all", "people", "agents"] as const
export type OwnerFilter = (typeof OWNERS)[number]
const OWNER_TEST: Readonly<Record<OwnerFilter, (f: Facts) => boolean>> = { all: () => true, people: (f) => f.person, agents: (f) => f.agent }

export interface Filters {
  chip: Chip | null
  owner: OwnerFilter
  /** Only what a document owns (its inline tables). */
  owned?: boolean
}

export const filterEntries = (items: readonly Entry[], { chip, owner, owned }: Filters) =>
  items.filter((e) => {
    const f = factsOf(e)
    return OWNER_TEST[owner](f) && (chip === null || f.chip === chip) && (!owned || f.owned)
  })

/** Counts for the chips, over what the owner filter already lets through (the chip's own filter is not applied to it). */
export const chipCounts = (items: readonly Entry[], owner: OwnerFilter): Record<Chip, number> => {
  const counts = Object.fromEntries(CHIPS.map((chip) => [chip, 0])) as Record<Chip, number>
  for (const e of items) {
    const f = factsOf(e)
    if (OWNER_TEST[owner](f)) counts[f.chip]++
  }
  return counts
}

/** How the list is ordered: by last change (grouped under date headings), by creation, or by name. */
export const SORTS = ["updated", "created", "title", "titleDesc"] as const
export type Sort = (typeof SORTS)[number]
const byName = (a: Entry, b: Entry) => factsOf(a).name.localeCompare(factsOf(b).name, undefined, { numeric: true, sensitivity: "base" })
const COMPARE: Readonly<Record<Sort, (a: Entry, b: Entry) => number>> = {
  updated: (a, b) => factsOf(b).updatedAt - factsOf(a).updatedAt,
  created: (a, b) => factsOf(b).createdAt - factsOf(a).createdAt,
  title: byName,
  titleDesc: (a, b) => byName(b, a)
}
// ponytail: sorts what is loaded (a page is 200); "Load more" brings older ones in by change date, then they sort in.
export const sortEntries = (items: readonly Entry[], sort: Sort): readonly Entry[] => [...items].sort(COMPARE[sort])

export type Row = { type: "heading"; key: DateGroupKey; count: number } | { type: "item"; entry: Entry }
/** Date headings with their items under them, in one flat list (what the virtualised list walks). */
export const rowsOf = (items: readonly Entry[], now?: number, grouped = true): Row[] =>
  !grouped ? items.map((entry) => ({ type: "item" as const, entry })) : groupByDate(items.map((entry) => ({ entry, updatedAt: entryTime(entry) })), now).flatMap((group) => [{ type: "heading" as const, key: group.key, count: group.items.length }, ...group.items.map(({ entry }) => ({ type: "item" as const, entry }))])

/** What narrows the list, in the order the chips show: the search text, the type, the owner, the document-tables filter. */
export type FilterId = "q" | "chip" | "owner" | "owned"
export const activeFilters = ({ q, chip, owner, owned }: Filters & { q: string }): FilterId[] =>
  (["q", "chip", "owner", "owned"] as const).filter((id) => ({ q: q.trim() !== "", chip: chip !== null, owner: owner !== "all", owned: owned === true })[id])
