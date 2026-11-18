// Work on the phone (design spec M4–M6 §1.2), the pure parts: what a conversation changed, grouped by reply; a
// file's unified diff as lines and the stretches between its hunks; the project's flat file list as folders; finding a
// file by name. The screens are work-*.tsx.
import type { FileChange, Message, WorkspaceFile } from "@zorel/contracts"
import { pictureTypeOf } from "@zorel/contracts/files"

// ---------- what changed, by reply ----------

export type ChangeGroup = { readonly turnId: string; readonly at: number; readonly agentId: string | null; readonly reverted: boolean; readonly files: ReadonlyArray<FileChange> }

// The replies that changed files, newest first (a reply undone stays, marked).
export function changeGroups(messages: ReadonlyArray<Message>): ChangeGroup[] {
  return messages
    .filter((m) => m.role === "assistant" && m.turnId && m.changes.length > 0)
    .map((m) => ({ turnId: m.turnId as string, at: m.at, agentId: m.agentId, reverted: m.revertedAt !== null, files: m.changes }))
    .sort((a, b) => b.at - a.at)
}

export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1)
export const folderOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "")
// A folder cut at its start to fit ("…/src/pages"): the end is what tells files apart.
export function shortFolder(folder: string, max = 28): string {
  if (folder.length <= max) return folder
  const tail = folder.slice(-(max - 2))
  const cut = tail.indexOf("/")
  return `…${cut >= 0 ? tail.slice(cut) : `/${tail}`}`
}
export const BADGE = { added: "N", modified: "M", deleted: "E" } as const

// ---------- a unified diff ----------

export type DiffLine = { readonly kind: "add" | "del" | "same"; readonly text: string; readonly old?: number | undefined; readonly new?: number | undefined }
export type DiffBlock = { readonly kind: "hunk"; readonly lines: ReadonlyArray<DiffLine> } | { readonly kind: "gap"; readonly count: number }

// A file's patch as hunks of lines, with the unchanged stretches between them counted ("··· 24 equal lines"). The
// header lines (diff --git, index, ---, +++) and "\ No newline at end of file" are left out.
export function parsePatch(patch: string): DiffBlock[] {
  const out: DiffBlock[] = []
  let lines: DiffLine[] | undefined
  let oldAt = 0
  let newAt = 0
  let lastOldEnd = 1
  for (const raw of patch.split("\n")) {
    const head = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw)
    if (head) {
      oldAt = Number(head[1])
      newAt = Number(head[3])
      const gap = oldAt - lastOldEnd
      if (gap > 0) out.push({ kind: "gap", count: gap })
      lines = []
      out.push({ kind: "hunk", lines })
      continue
    }
    if (!lines) continue
    if (raw.startsWith("+")) lines.push({ kind: "add", text: raw.slice(1), new: newAt++ })
    else if (raw.startsWith("-")) lines.push({ kind: "del", text: raw.slice(1), old: oldAt++ })
    else if (raw.startsWith(" ")) lines.push({ kind: "same", text: raw.slice(1), old: oldAt++, new: newAt++ })
    else continue // "\ No newline at end of file", a trailing empty line
    lastOldEnd = oldAt
  }
  return out
}

// ---------- the project's files, as folders ----------

export type Entry = { readonly kind: "folder"; readonly name: string; readonly path: string; readonly count: number } | { readonly kind: "file"; readonly name: string; readonly path: string; readonly status: WorkspaceFile["status"] }

// What's in `folder` ("" is the project's top): folders first, then files, each by name.
export function entriesIn(files: ReadonlyArray<WorkspaceFile>, folder: string): Entry[] {
  const prefix = folder ? `${folder}/` : ""
  const folders = new Map<string, number>()
  const out: Entry[] = []
  for (const f of files) {
    if (!f.path.startsWith(prefix)) continue
    const rest = f.path.slice(prefix.length)
    const slash = rest.indexOf("/")
    if (slash >= 0) {
      const name = rest.slice(0, slash)
      folders.set(name, (folders.get(name) ?? 0) + 1)
    } else if (rest) out.push({ kind: "file", name: rest, path: f.path, status: f.status })
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true })
  return [...[...folders].map(([name, count]) => ({ kind: "folder" as const, name, path: prefix + name, count })).sort(byName), ...out.sort(byName)]
}

// Files whose name has what was typed (case and accents aside), the closest first, at most `limit`.
export function findFiles(files: ReadonlyArray<WorkspaceFile>, query: string, limit = 50): WorkspaceFile[] {
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  const q = fold(query.trim())
  if (!q) return []
  return files
    .filter((f) => fold(baseName(f.path)).includes(q))
    .sort((a, b) => Number(!fold(baseName(a.path)).startsWith(q)) - Number(!fold(baseName(b.path)).startsWith(q)) || a.path.length - b.path.length)
    .slice(0, limit)
}

// The reader: what doesn't open on the phone (binary, over 1 MB, or removed), and what reads as Markdown.
export const READ_MAX_BYTES = 1024 * 1024
export const opensHere = (file: { contents: string | null; size: number }) => file.contents !== null && file.size <= READ_MAX_BYTES
export const isMarkdown = (path: string) => /\.(md|markdown|mdx)$/i.test(path)
// The pictures the reader shows: the contract's raster types (an SVG is never sent, so it isn't offered either).
export const isPicture = (path: string) => pictureTypeOf(path) !== undefined

// "Ask for a change in this file", "Ask {agent} to resolve": the box's start, addressed to the agent by its handle.
export const askAgent = (agent: string, sentence: string) => `@${agent} ${sentence}`

// git refused over a conflict (its own words, in English): resolving by hand stays on the computer.
export const isConflict = (message: string) => /\bconflict/i.test(message)
