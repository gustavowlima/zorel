// The folder tree's pure rules for the Artefatos screen (spec 044, "Folders"): children, the way up for the breadcrumb, the
// rows of the "Move to" picker, the error words, the drag payload. The server holds the real rules; these only keep the screen
// from offering what it would refuse. Lookup tables, no chains.
import { type AccessGain, type ArtifactFolder, EngineError, MAX_FOLDER_DEPTH } from "@zorel/client"

export const childrenOf = (folders: readonly ArtifactFolder[], parentId: string | null) => folders.filter((f) => f.parentId === parentId)

/** The folder and its ancestors, from the top; undefined when the id is not in the list (deleted, or not visible). */
export const pathOf = (folders: readonly ArtifactFolder[], id: string): ArtifactFolder[] | undefined => {
  const path: ArtifactFolder[] = []
  for (let at: string | null = id; at !== null; ) {
    const folder = folders.find((f) => f.id === at)
    if (!folder || path.length >= MAX_FOLDER_DEPTH * 2) return undefined
    path.unshift(folder)
    at = folder.parentId
  }
  return path
}

const subtreeIds = (folders: readonly ArtifactFolder[], id: string): Set<string> => {
  const ids = new Set([id])
  for (let grew = true; grew; ) {
    grew = false
    for (const f of folders) {
      if (f.parentId === null || !ids.has(f.parentId) || ids.has(f.id)) continue
      ids.add(f.id)
      grew = true
    }
  }
  return ids
}
const heightOf = (folders: readonly ArtifactFolder[], id: string): number => 1 + Math.max(0, ...childrenOf(folders, id).map((f) => heightOf(folders, f.id)))

export interface PickerRow { readonly folder: ArtifactFolder; readonly depth: number; readonly disabled: boolean }
/** What is being moved: an artifact, or a folder (whose own subtree and depth limit the targets). */
export type Moving = { readonly kind: "artifact" } | { readonly kind: "folder"; readonly id: string }

/**
 * The tree flattened in display order, each row with its depth (1 at the top). A row is disabled when the move would be
 * refused: the place it already is, a folder inside the moving folder (a cycle), or a target that makes the tree too deep, or one the person cannot file in (they need edit on it: a restricted folder never qualifies).
 */
export const pickerRows = (folders: readonly ArtifactFolder[], moving: Moving, currentParentId: string | null): PickerRow[] => {
  const blocked = moving.kind === "folder" ? subtreeIds(folders, moving.id) : new Set<string>()
  const height = moving.kind === "folder" ? heightOf(folders, moving.id) : 0
  const rows: PickerRow[] = []
  const walk = (parentId: string | null, depth: number) => {
    for (const folder of childrenOf(folders, parentId)) {
      rows.push({ folder, depth, disabled: blocked.has(folder.id) || folder.id === currentParentId || depth + height > MAX_FOLDER_DEPTH || folder.access !== "edit" })
      walk(folder.id, depth + 1)
    }
  }
  walk(null, 1)
  return rows
}

/** Whether the top level ("Artefatos") is a valid target: not where it already is. */
export const rootIsTarget = (currentParentId: string | null) => currentParentId !== null

/** The typed engine errors a folder call can answer, as the messages key of their sentence. */
export const ERROR_WORDS = {
  "folder.name_taken": "errNameTaken",
  "folder.depth_exceeded": "errDepth",
  "folder.cycle": "errCycle",
  "folder.not_found": "errNotFound"
} as const
export type FolderErrorKey = (typeof ERROR_WORDS)[keyof typeof ERROR_WORDS]
/** The engine's error tag (it travels in the error's message or name) as the key of a sentence; undefined for any other failure. */
export const folderErrorKey = (error: unknown): FolderErrorKey | undefined => {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error)
  const tag = (Object.keys(ERROR_WORDS) as Array<keyof typeof ERROR_WORDS>).find((key) => text.includes(key))
  return tag && ERROR_WORDS[tag]
}

/** The drag payload of an artifact card or row: its id under this type (a file dragged in from the desktop has none). */
export const ARTIFACT_DRAG = "application/x-zorel-artifact"
export const isArtifactDrag = (types: readonly string[] | undefined) => (types ?? []).includes(ARTIFACT_DRAG)
export const isFileDrag = (types: readonly string[] | undefined) => (types ?? []).includes("Files")

/** Folders show only while browsing: a search, a filter or the trash looks at artifacts across every folder. */
export const showsFolders = (state: { q: string; trashed: boolean; chip: unknown; owner: string; owned: boolean }) =>
  state.q.trim() === "" && !state.trashed && state.chip === null && state.owner === "all" && !state.owned

/** The people and agents who would gain access, when the engine refused a move for that reason (`folder.widens`); undefined for any other failure. */
export const widensOf = (error: unknown): readonly AccessGain[] | undefined => {
  const body = error instanceof EngineError ? (error.body as { _tag?: string; gains?: readonly AccessGain[] } | undefined) : undefined
  return body?._tag === "folder.widens" ? (body.gains ?? []) : undefined
}
