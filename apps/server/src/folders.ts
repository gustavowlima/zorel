// The subfolders of one folder, for picking a project's folder (the New project dialog). Only names and paths of
// folders, never file contents; `~` and nothing both mean the home folder.
// On a team server (FolderRoots, from ZOREL_FOLDER_ROOTS) only inside the allowed roots: listing is reading, free to
// any of an admin's sessions, phones included, so a stolen one mustn't map the server. There a folder is judged by its
// real path (a link that leads out of the roots is neither listed nor followed), hidden folders (.ssh, .config…) and
// Zorel's own data are left out, and a path outside the roots is refused before the disk is asked whether it exists.
import { type FolderListing, MAX_FOLDERS, WorkspaceInvalid } from "@zorel/contracts"
import { Context } from "effect"
import { existsSync, lstatSync, readdirSync, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"

export interface FolderLimit {
  readonly roots: ReadonlyArray<string> // absolute; the folders projects are picked from
  readonly hide?: ReadonlyArray<string> // never listed nor listable inside (Zorel's data folder)
}
// Set by the team server's guard (server-routes.ts); locally there's no limit: it's the person's own computer.
export const FolderRoots = Context.Reference<FolderLimit | undefined>("FolderRoots", { defaultValue: () => undefined })

const isDir = (p: string) => {
  try {
    return statSync(p).isDirectory() // follows links: a link to a folder counts
  } catch {
    return false
  }
}
const realOf = (p: string) => {
  try {
    return realpathSync(p)
  } catch {
    return undefined
  }
}
const isLink = (p: string) => {
  try {
    return lstatSync(p).isSymbolicLink()
  } catch {
    return false
  }
}
const inside = (path: string, root: string) => path === root || path.startsWith(root.endsWith(sep) ? root : root + sep)
const refused = (reason: WorkspaceInvalid["reason"]) => new WorkspaceInvalid({ reason })

// A limit made concrete: its roots as written and as real paths (a root may itself be a link, /var → /private/var).
function bounds(limit: FolderLimit) {
  const roots = limit.roots.map((r) => resolve(r)).flatMap((written) => {
    const real = realOf(written)
    return real && isDir(real) ? [{ written, real }] : []
  })
  const hidden = (limit.hide ?? []).flatMap((h) => [resolve(h), realOf(h)].filter((x): x is string => !!x))
  // Inside a root, no hidden folder below it, and not Zorel's data: judged on a real path.
  const allows = (real: string) =>
    !hidden.some((h) => inside(real, h)) &&
    roots.some((r) => inside(real, r.real) && !relative(r.real, real).split(sep).some((part) => part.startsWith(".")))
  // Before touching the disk: the path as written must be inside a root (either form), or it isn't asked about.
  const mayAsk = (raw: string) => roots.some((r) => inside(raw, r.written) || inside(raw, r.real))
  return { roots, allows, mayAsk }
}

// Whether a team server takes `path` as a project's folder (QA C1): the listing's own rule, on the real path, so a
// project can only be pointed where the picker could have gone. A folder that doesn't exist yet (a clone's target) is
// judged by its parent's real path plus its name.
export function folderAllowed(limit: FolderLimit, path: string): boolean {
  if (!isAbsolute(path) || path.includes("\0")) return false
  const raw = resolve(path)
  const parent = realOf(dirname(raw))
  const real = realOf(raw) ?? (parent && join(parent, basename(raw)))
  return !!real && bounds(limit).allows(real)
}
// Whether `path` names the folder a project already has (`current`, stored real): written as it is, or leading there.
export const sameFolder = (path: string, current: string) => path === current || realOf(path) === current

export function listFolders(dir: string | undefined, home = homedir(), limit?: FolderLimit): FolderListing {
  const b = limit && bounds(limit)
  if (b && b.roots.length === 0) throw refused("forbidden")
  const realHome = realOf(home) ?? home
  // `~` on a team server: the home folder when it's allowed, else the first root.
  const start = !b || b.allows(realHome) ? home : b.roots[0]!.real
  const expanded = !dir || dir === "~" ? start : dir.startsWith("~/") ? join(home, dir.slice(2)) : dir
  if (!isAbsolute(expanded)) throw refused("relative")
  if (expanded.includes("\0")) throw refused("forbidden")
  const raw = resolve(expanded) // "..": judged by where it leads
  if (b && !b.mayAsk(raw)) throw refused("forbidden")
  if (!existsSync(raw)) throw refused("missing")
  const real = realpathSync(raw)
  if (!isDir(real)) throw refused("not_directory")
  if (b && !b.allows(real)) throw refused("forbidden")
  let names: string[]
  try {
    names = readdirSync(real)
  } catch {
    throw refused("forbidden") // no permission to read it
  }
  // On a team server a subfolder is shown only when it may be listed: visible, and leading inside the roots.
  const shown = (name: string) => {
    const path = join(real, name)
    if (!b) return isDir(path)
    if (name.startsWith(".")) return false
    const target = isLink(path) ? realOf(path) : path
    return !!target && isDir(target) && b.allows(target)
  }
  // Visible folders first, then hidden ones (.config…); each group alphabetical.
  const folders = names
    .filter(shown)
    .sort((x, y) => Number(x.startsWith(".")) - Number(y.startsWith(".")) || x.localeCompare(y, undefined, { sensitivity: "base" }))
    .slice(0, MAX_FOLDERS)
    .map((name) => ({ name, path: join(real, name), git: existsSync(join(real, name, ".git")) }))
  const parent = dirname(real)
  const atTop = parent === real || (b !== undefined && (b.roots.some((r) => r.real === real) || !b.allows(parent)))
  return { dir: real, home: realHome, parent: atTop ? null : parent, folders, ...(b && { roots: b.roots.map((r) => r.real) }) }
}
