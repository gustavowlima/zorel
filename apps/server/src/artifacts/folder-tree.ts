// The rules of the folder tree as pure functions over a flat list (spec 044, "Folders"): depth, cycles, sibling names and
// who sees what. No database here, so every rule is a table test.
import { MAX_FOLDER_DEPTH } from "@zorel/contracts/artifact-folders"

export interface FolderNode { readonly id: string; readonly name: string; readonly parentId: string | null; readonly createdBy: string }

const byId = (all: ReadonlyArray<FolderNode>) => new Map(all.map((f) => [f.id, f]))

/** Depth of a folder: 1 at the root. 0 for `null` (the root itself). A broken chain stops at the cap, never loops. */
export const depthOf = (all: ReadonlyArray<FolderNode>, id: string | null): number => {
  const nodes = byId(all)
  let depth = 0
  for (let at = id; at !== null && depth <= MAX_FOLDER_DEPTH * 2; at = nodes.get(at)?.parentId ?? null) depth++
  return depth
}

/** Levels in the subtree of a folder, itself included: a leaf is 1. */
export const heightOf = (all: ReadonlyArray<FolderNode>, id: string): number => {
  const kids = (parent: string, seen: ReadonlySet<string>): number => {
    const below = all.filter((f) => f.parentId === parent && !seen.has(f.id))
    return 1 + Math.max(0, ...below.map((f) => kids(f.id, new Set([...seen, f.id]))))
  }
  return kids(id, new Set([id]))
}

/** Whether filing `id` under `parentId` would make it its own ancestor (a folder under itself or under its own subtree). */
export const wouldCycle = (all: ReadonlyArray<FolderNode>, id: string, parentId: string | null): boolean => {
  const nodes = byId(all)
  for (let at = parentId, steps = 0; at !== null && steps <= all.length; at = nodes.get(at)?.parentId ?? null, steps++) if (at === id) return true
  return false
}

/** Whether `id` placed under `parentId` keeps the whole subtree within the depth cap. */
export const fitsDepth = (all: ReadonlyArray<FolderNode>, id: string | null, parentId: string | null): boolean =>
  depthOf(all, parentId) + (id === null ? 1 : heightOf(all, id)) <= MAX_FOLDER_DEPTH

export const nameKey = (name: string) => name.trim().toLowerCase()
/** Sibling names compare ignoring case and edge spaces. */
export const nameTaken = (all: ReadonlyArray<FolderNode>, parentId: string | null, name: string, exceptId?: string): boolean =>
  all.some((f) => f.parentId === parentId && f.id !== exceptId && nameKey(f.name) === nameKey(name))

/** `name`, or `name (2)`, `name (3)`... when taken, cut so it still fits the 80 characters. */
export const freeName = (taken: ReadonlySet<string>, name: string, max = 80): string => {
  if (!taken.has(nameKey(name))) return name
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`
    const next = `${name.slice(0, max - suffix.length).trimEnd()}${suffix}`
    if (!taken.has(nameKey(next))) return next
  }
}

/**
 * The folders a person sees: the ones they made, and the ones holding an artifact they can read, plus every ancestor of
 * those (so the way down to them can be walked). Never widens anything: it only decides which folder names are listed.
 */
export const visibleIds = (all: ReadonlyArray<FolderNode>, personId: string | null, holders: ReadonlySet<string>): Set<string> => {
  const nodes = byId(all)
  const seen = new Set<string>()
  for (const f of all) {
    if (!(f.createdBy === personId || holders.has(f.id))) continue
    for (let at: string | null = f.id; at !== null && !seen.has(at); at = nodes.get(at)?.parentId ?? null) seen.add(at)
  }
  return seen
}
