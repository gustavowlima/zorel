// Find in files (the Files panel's Search). The files searched are the ones the tree lists (workspace.ts: the folder's
// checkpoint, so .gitignore is respected and .git and node_modules are never in it); each is read as text, skipped when
// it is binary, over 1 MB or not a regular file (a symlink could point outside the folder), and searched line by line
// with a JS RegExp, so the pattern means the same on every computer.
// ponytail: a TS walk, no ripgrep binary to ship per platform; fine for the tree's 5000-file cap. Swap in rg --json if
// big folders get slow.
import { type FindResult, MAX_FIND_FILES, MAX_FIND_MATCHES } from "@zorel/contracts"
import { Effect, FileSystem } from "effect"
import { lstatSync } from "node:fs"
import { inside } from "./fs-ops.ts"

const MAX_FILE_BYTES = 1024 * 1024
const PREVIEW_CHARS = 200 // the line shown, at most
const LEAD_CHARS = 40 // kept before the first match when the line is cut

// The search as a RegExp; throws a SyntaxError when a typed regex doesn't compile.
export function findPattern(o: { readonly text: string; readonly caseSensitive?: boolean; readonly wholeWord?: boolean; readonly regex?: boolean }): RegExp {
  const source = o.regex ? o.text : RegExp.escape(o.text)
  return new RegExp(o.wholeWord ? `\\b(?:${source})\\b` : source, o.caseSensitive ? "g" : "gi")
}

// Comma-separated globs as an editor takes them: one without a slash matches a name at any depth (`*.ts`, `dist`),
// and a folder matches what it holds.
export function globsOf(list: string | undefined): Bun.Glob[] {
  return (list ?? "")
    .split(",")
    .map((g) => g.trim().replace(/^\.\//, "").replace(/\/$/, ""))
    .filter(Boolean)
    .flatMap((g) => (g.includes("/") ? [g, `${g}/**`] : [`**/${g}`, `**/${g}/**`]))
    .map((g) => new Bun.Glob(g))
}

const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff
const bytes = (s: string) => Buffer.byteLength(s, "utf8")

// One line's matches as [start, end) in UTF-16 units; empty matches are skipped.
function matchesIn(line: string, pattern: RegExp): Array<[number, number]> {
  return [...line.matchAll(pattern)].filter((m) => m[0].length > 0).map((m) => [m.index, m.index + m[0].length])
}

// The line around its first match (leading spaces dropped, cut to PREVIEW_CHARS), with byte ranges into it.
export function previewOf(line: string, found: ReadonlyArray<[number, number]>) {
  const first = found[0]![0]
  const indent = line.length - line.trimStart().length
  let from = Math.min(first, line.length > PREVIEW_CHARS ? Math.max(indent, first - LEAD_CHARS) : indent)
  let to = Math.min(line.length, from + PREVIEW_CHARS)
  // Never cut an emoji (a surrogate pair) in half: the client's JSON reader refuses a lone half.
  if (isLow(line.charCodeAt(from)) && from > 0) from--
  if (to < line.length && isLow(line.charCodeAt(to))) to--
  const preview = line.slice(from, to)
  const ranges = found
    .filter(([s]) => s < to)
    .map(([s, e]) => ({ start: bytes(line.slice(from, s)), end: bytes(line.slice(from, Math.min(e, to))) }))
  return { offset: bytes(line.slice(0, from)), preview, ranges }
}

// Interrupted (the client cancelled or went away), it stops at the file it is on.
export const findIn = Effect.fn("find.in")(function* (root: string, paths: ReadonlyArray<string>, pattern: RegExp, include: Bun.Glob[], exclude: Bun.Glob[]): Effect.fn.Return<FindResult, never, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem
  const files: Array<FindResult["files"][number]> = []
  let matches = 0
  let truncated = false
  for (const path of paths) {
    if (truncated) break
    if (include.length && !include.some((g) => g.match(path))) continue
    if (exclude.some((g) => g.match(path))) continue
    let abs: string
    try {
      abs = inside(root, path)
      const st = lstatSync(abs)
      if (!st.isFile() || st.size > MAX_FILE_BYTES) continue
    } catch {
      continue // gone since it was listed, or outside the folder
    }
    const read = yield* fs.readFile(abs).pipe(Effect.catch((e) => Effect.as(Effect.logWarning("find: not read", path, e.message), undefined)))
    if (!read) continue
    const raw = Buffer.from(read)
    if (raw.subarray(0, 8000).includes(0)) continue // binary
    const lines: Array<FindResult["files"][number]["lines"][number]> = []
    const text = raw.toString("utf8").split(/\r?\n/)
    let here = 0
    for (let i = 0; i < text.length; i++) {
      const found = matchesIn(text[i]!, pattern)
      if (!found.length) continue
      const room = MAX_FIND_MATCHES - matches - here
      if (room <= 0) {
        truncated = true
        break
      }
      const kept = found.slice(0, room)
      if (kept.length < found.length) truncated = true
      here += kept.length
      lines.push({ line: i + 1, ...previewOf(text[i]!, kept) })
    }
    if (!lines.length) continue
    if (files.length >= MAX_FIND_FILES) {
      truncated = true
      break
    }
    files.push({ path, lines })
    matches += here
  }
  return { files, matches, truncated }
})
