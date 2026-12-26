// The Files tab's rules (apps/desktop/src/screens/chat/files.rs, find.rs): the tree, what a search names, the rows the
// keys walk, where a renamed path's open tab goes, and a match's place in a file's text.
import type { FileStatus, WorkspaceFile } from "./types"

export interface Node {
  name: string
  path: string
  /** Its own change, or (a folder) that something inside changed. */
  status: FileStatus | null
  /** null: a file. */
  children: Node[] | null
}

/** The files as a tree, folders first then by name. */
export function treeOf(files: readonly WorkspaceFile[]): Node[] {
  const top: Node[] = []
  const insert = (level: Node[], parts: readonly string[], prefix: string, status: FileStatus | null) => {
    const [name, ...rest] = parts
    if (name === undefined) return
    const path = prefix === "" ? name : `${prefix}/${name}`
    const leaf = rest.length === 0
    let node = level.find((each) => each.name === name && (each.children !== null) !== leaf)
    if (!node) {
      node = { name, path, status: leaf ? status : null, children: leaf ? null : [] }
      level.push(node)
    }
    if (!leaf && node.children) {
      if (status !== null && node.status === null) node.status = "modified"
      insert(node.children, rest, path, status)
    }
  }
  const sort = (level: Node[]) => {
    level.sort((a, b) => Number(b.children !== null) - Number(a.children !== null) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    for (const node of level) if (node.children) sort(node.children)
  }
  for (const file of files) insert(top, file.path.split("/").filter((part) => part !== ""), "", file.status)
  sort(top)
  return top
}

/** The files a search names, best first: the name starts with it, the name has it, the path has it. */
export function filesNamed(files: readonly WorkspaceFile[], query: string): WorkspaceFile[] {
  const q = query.trim().toLowerCase()
  if (q === "") return []
  const rank = ({ path }: WorkspaceFile) => {
    const at = path.toLowerCase().lastIndexOf(q)
    const name = path.lastIndexOf("/") + 1
    return at < 0 ? 3 : at === name ? 0 : at > name ? 1 : 2
  }
  return files
    .map((file) => ({ file, rank: rank(file) }))
    .filter((each) => each.rank < 3)
    .sort((a, b) => a.rank - b.rank || a.file.path.length - b.file.path.length || (a.file.path < b.file.path ? -1 : 1))
    .map((each) => each.file)
}

/** The folder's default open rows: the top folders that hold changes. */
export const defaultExpanded = (list: readonly Node[]) => new Set(list.filter((node) => node.children !== null && node.status !== null).map((node) => node.path))

export interface Row {
  path: string
  folder: boolean
  node: Node
  depth: number
}

/** The rows the tree shows, top to bottom. */
export function visibleRows(nodes: readonly Node[], expanded: ReadonlySet<string>, depth = 0): Row[] {
  return nodes.flatMap((node) => [
    { path: node.path, folder: node.children !== null, node, depth },
    ...(node.children && expanded.has(node.path) ? visibleRows(node.children, expanded, depth + 1) : [])
  ])
}

/** The paths from `from` to `to` in the order the tree shows them (either way round). */
export function between(rows: readonly { path: string }[], from: string, to: string): string[] {
  const a = rows.findIndex((row) => row.path === from)
  const b = rows.findIndex((row) => row.path === to)
  if (a < 0 || b < 0) return [to]
  return rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((row) => row.path)
}

export const parentOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "")

/** Rows dropped on `folder` ("" is the top): never into themselves, and a row already there stays. */
export const movable = (folder: string, paths: readonly string[]) => paths.filter((p) => folder !== p && !folder.startsWith(`${p}/`) && parentOf(p) !== folder)

/** Where `path` is after `from` became `to` (a file or a folder with what is inside it). */
export function followed(path: string, from: string, to: string): string {
  if (path === from) return to
  return path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path
}

/** Whether a delete of `deleted` takes `path` with it (the path itself, or something inside a deleted folder). */
export const goneWith = (path: string, deleted: readonly string[]) => deleted.some((d) => path === d || path.startsWith(`${d}/`))

/**
 * The UTF-16 range in `text` of the match the engine names by line (1-based) and UTF-8 byte columns in that line,
 * clamped to the line and to character boundaries.
 */
export function lineRange(text: string, line: number, startByte: number, endByte: number): [number, number] {
  const bytes = new TextEncoder().encode(text)
  let start = 0
  for (let seen = 1; seen < line && start < bytes.length; start++) if (bytes[start] === 0x0a) seen++
  let lineEnd = bytes.indexOf(0x0a, start)
  if (lineEnd < 0) lineEnd = bytes.length
  const boundary = (column: number) => {
    let at = Math.min(start + column, lineEnd)
    while (at > 0 && at < bytes.length && ((bytes[at] ?? 0) & 0xc0) === 0x80) at--
    return at
  }
  const index = (byte: number) => new TextDecoder().decode(bytes.slice(0, byte)).length
  return [index(boundary(startByte)), index(boundary(endByte))]
}
