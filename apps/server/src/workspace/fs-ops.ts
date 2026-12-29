// The Files panel's operations on a chat's folder (as in an editor's explorer): new file, rename, move, delete to
// Zorel's trash (undo puts it back), reveal in the system's file manager, open in the default app. Every path is
// checked to be inside the folder (on Windows too: relative paths, either separator). Windows, macOS and Linux.
import { closeSync, constants, cpSync, existsSync, fstatSync, ftruncateSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { inDotGit, real, SECRET_PATHS, within } from "#server/engines/fs-scope"

export class FsError extends Error {}

// Containment is checked twice and both must pass: lexically (no "..", no absolute path, either separator) and by REAL
// path (symlinks, junctions, 8.3 short names and /var → /private/var resolved by fs-scope's `real`), so a link inside
// the folder that points outside can't be followed out. Residual race: we resolve, then use; a link swapped in between
// could still be followed. Accepted: the folder is the agent's own sandbox and these ops act for its owner.
function lexical(root: string, path: string): string {
  const abs = resolve(root, path)
  const rel = relative(root, abs)
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new FsError("outside the folder")
  return abs
}
const isLink = (abs: string) => {
  try {
    return lstatSync(abs).isSymbolicLink()
  } catch {
    return false
  }
}
// Something is there, a dangling link included (existsSync follows links and says no).
const present = (abs: string) => existsSync(abs) || isLink(abs)

// The absolute path for `path` (relative to `root`) to read, write or open THROUGH: refused when it leaves the folder,
// by text or by real path (a link resolving outside, a dangling link whose target can't be checked).
export function inside(root: string, path: string): string {
  const abs = lexical(root, path)
  const target = real(abs)
  if (!within(real(root), target) || (isLink(abs) && !existsSync(abs)) || secret(target)) throw new FsError("outside the folder")
  return abs
}

// The home's secret folders (keys, tokens) stay out of reach even when the chat's folder holds them (a project at ~).
const secret = (target: string) => {
  const home = real(homedir())
  return SECRET_PATHS.some((p) => within(join(home, p), target))
}

// A file opened ONCE by its real path, never following a link at the last step (O_NOFOLLOW; Windows has none and keeps
// the real-path check), non-blocking so a FIFO can't hang the server; the descriptor must be a regular file, and the
// caller reads or writes through it, not the path again. Intermediate folders can still be swapped between the check
// and the open: the residual race noted above.
const NOFOLLOW = constants.O_NOFOLLOW ?? 0
function openFile(root: string, path: string, flags: number): { fd: number; size: number } {
  const fd = openSync(real(inside(root, path)), flags | NOFOLLOW | (constants.O_NONBLOCK ?? 0))
  const info = fstatSync(fd)
  if (info.isFile()) return { fd, size: info.size }
  closeSync(fd)
  throw new FsError("not found")
}

// git's own folder (its config names programs git runs): changed only through git. By text and by real path.
function notGit(root: string, abs: string) {
  if (inDotGit(relative(root, abs)) || inDotGit(relative(real(root), join(real(dirname(abs)), basename(abs))))) throw new FsError("git keeps this folder")
}

// The absolute path of an entry ITSELF (rename, move, delete, restore act on a link, never its target): its own
// location must be inside, i.e. its parent folder by real path.
function entry(root: string, path: string): string {
  const abs = lexical(root, path)
  if (!within(real(root), real(dirname(abs)))) throw new FsError("outside the folder")
  notGit(root, abs)
  return abs
}

// A move that also works across disks (rename fails with EXDEV there: copy, then remove).
function move(from: string, to: string) {
  mkdirSync(dirname(to), { recursive: true })
  try {
    renameSync(from, to)
  } catch (e) {
    if ((e as { code?: string }).code !== "EXDEV") throw e
    cpSync(from, to, { recursive: true })
    rmSync(from, { recursive: true, force: true })
  }
}

export function createFile(root: string, path: string) {
  const abs = entry(root, path)
  if (present(abs)) throw new FsError("already exists")
  mkdirSync(dirname(abs), { recursive: true }) // "src/new/a.ts" makes the folders, as an editor does
  writeFileSync(abs, "", { flag: "wx" }) // O_EXCL: never through something that appeared since the check
}

export function renamePath(root: string, from: string, to: string) {
  const [a, b] = [entry(root, from), entry(root, to)]
  if (!present(a)) throw new FsError("not found")
  if (present(b)) throw new FsError("already exists")
  move(a, b)
}

// The selection without items inside a selected folder (they go with it).
const outermost = (paths: ReadonlyArray<string>) => paths.filter((p) => !paths.some((q) => q !== p && p.startsWith(`${q}/`)))

// Into a folder of the tree ("" is the root). A folder can't go into itself.
export function moveInto(root: string, paths: ReadonlyArray<string>, folder: string) {
  const target = folder ? inside(root, folder) : root
  notGit(root, join(real(target), "x"))
  for (const p of outermost(paths)) {
    const from = entry(root, p)
    const to = join(target, basename(from))
    if (to === from) continue
    if (`${target}${sep}`.startsWith(`${from}${sep}`)) throw new FsError("a folder can't go into itself")
    if (present(to)) throw new FsError(`${basename(from)} already exists there`)
    move(from, to)
  }
}

// Deleted items go to <trash>/<id>/ keeping their paths; `id` undoes it while it's there (a week).
const KEEP_MS = 7 * 86_400_000
export function trash(root: string, paths: ReadonlyArray<string>, trashDir: string): string {
  const id = `${Date.now()}`
  if (existsSync(trashDir)) for (const old of readdirSync(trashDir)) if (Number(old) < Date.now() - KEEP_MS) rmSync(join(trashDir, old), { recursive: true, force: true })
  for (const p of outermost(paths)) {
    const from = entry(root, p)
    if (present(from)) move(from, join(trashDir, id, relative(root, from)))
  }
  return id
}

export function restore(root: string, id: string, trashDir: string) {
  if (!/^\d+$/.test(id)) throw new FsError("unknown")
  const dir = join(trashDir, id)
  if (!existsSync(dir)) throw new FsError("already emptied")
  // Each entry goes back whole where its place is free; into a folder that exists again, entry by entry (lstat: a
  // trashed link goes back as a link, never walked into).
  const back = (from: string) => {
    const to = entry(root, relative(dir, from))
    if (!present(to)) return move(from, to)
    if (lstatSync(from).isDirectory()) for (const n of readdirSync(from)) back(join(from, n))
  }
  for (const n of readdirSync(dir)) back(join(dir, n))
  rmSync(dir, { recursive: true, force: true })
}

// A file's text for the viewer; null when it's binary (a NUL byte early on) or too big to show.
const MAX_VIEW_BYTES = 1024 * 1024
export function readText(root: string, path: string): { contents: string | null; size: number } {
  const { fd, size } = openFile(root, path, constants.O_RDONLY)
  try {
    if (size > MAX_VIEW_BYTES) return { contents: null, size }
    const bytes = Buffer.alloc(size)
    let read = 0
    while (read < size) {
      const n = readSync(fd, bytes, read, size - read, read)
      if (n === 0) break
      read += n
    }
    const got = bytes.subarray(0, read)
    return { contents: got.subarray(0, 8000).includes(0) ? null : got.toString("utf8"), size }
  } finally {
    closeSync(fd)
  }
}

// A file's path inside the folder, for sending its own bytes (pictures, audio, video). Throws when the path leaves the
// folder, names no file, or the file is larger than `maxBytes` (the kind's cap; the phone's 10 MB by default).
const MAX_RAW_BYTES = 10 * 1024 * 1024
export function rawPath(root: string, path: string, maxBytes = MAX_RAW_BYTES): string {
  const abs = real(inside(root, path)) // the file route opens it by path: the real one, checked just now
  const info = statSync(abs)
  if (!info.isFile() || info.size > maxBytes) throw new FsError("not a file that can be sent")
  return abs
}

// The Files panel's editor saving a file it opened: only a file that already exists inside the folder (a new one is
// the "create" op), only text, never larger than what the panel can open.
export function writeText(root: string, path: string, contents: string): { size: number } {
  const bytes = Buffer.from(contents, "utf8")
  if (bytes.length > MAX_VIEW_BYTES) throw new FsError("too large")
  let opened: { fd: number }
  try {
    notGit(root, inside(root, path))
    notGit(root, real(inside(root, path)))
    opened = openFile(root, path, constants.O_WRONLY) // no O_CREAT: only a file that exists; truncated once checked
  } catch (e) {
    throw e instanceof FsError ? e : new FsError("not found")
  }
  try {
    ftruncateSync(opened.fd, 0)
    writeSync(opened.fd, bytes, 0, bytes.length, 0)
  } finally {
    closeSync(opened.fd)
  }
  return { size: bytes.length }
}

// The system's own commands: open in the default app, or show it selected in the file manager.
export function osCommand(action: "open" | "reveal", abs: string, platform = process.platform): string[] {
  if (platform === "darwin") return action === "open" ? ["open", abs] : ["open", "-R", abs]
  // Windows: never through cmd, which would read & | ^ in a file name as commands. FileProtocolHandler takes the rest
  // of its command line as the path.
  if (platform === "win32") return action === "open" ? ["rundll32", "url.dll,FileProtocolHandler", abs] : ["explorer", `/select,${abs}`]
  return ["xdg-open", action === "open" ? abs : dirname(abs)] // Linux file managers don't share a "select" flag
}
