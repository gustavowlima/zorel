import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { folderAllowed, listFolders, sameFolder } from "./folders.ts"

test("folders: only folders, visible first, git marked; ~ is home; a file or a relative path is refused", () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "zorel-folders-")))
  for (const d of ["zeta", "Alpha", ".config", "repo/.git"]) mkdirSync(join(home, d), { recursive: true })
  writeFileSync(join(home, "notes.txt"), "x")

  const l = listFolders("~", home)
  expect(l.dir).toBe(home)
  expect(l.folders.map((f) => f.name)).toEqual(["Alpha", "repo", "zeta", ".config"])
  expect(l.folders.find((f) => f.name === "repo")?.git).toBe(true)
  expect(l.roots).toBeUndefined() // locally: no limit
  expect(listFolders("~/repo", home).folders.map((f) => f.name)).toEqual([".git"])
  expect(listFolders(undefined, home).dir).toBe(home)
  expect(listFolders(join(home, "zeta"), home).parent).toBe(home)

  expect(() => listFolders(join(home, "notes.txt"), home)).toThrow()
  expect(() => listFolders("relative/path", home)).toThrow()
  expect(() => listFolders(join(home, "nope"), home)).toThrow()
})

// A team server: a home with projects, Zorel's data, hidden folders and links in and out; a secret folder beside the
// root, and a sibling whose name starts like the root's.
function teamServer() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "zorel-roots-")))
  const root = join(base, "home")
  const outside = join(base, "secret")
  for (const d of ["home/loja/.git", "home/site/src", "home/.ssh/keys", "home/.zorel/runs", "secret/payroll", "home-evil/x"]) mkdirSync(join(base, d), { recursive: true })
  symlinkSync(outside, join(root, "atalho")) // a link out of the root
  symlinkSync(join(root, "site"), join(root, "site-link")) // a link that stays inside
  symlinkSync(join(base, "home"), join(base, "via-link")) // the root reached by another name
  const limit = { roots: [root], hide: [join(root, ".zorel")] }
  const reason = (dir: string, l: { roots: ReadonlyArray<string>; hide?: ReadonlyArray<string> } = limit) => {
    try {
      listFolders(dir, root, l)
      return "listed"
    } catch (e) {
      return (e as { reason: string }).reason
    }
  }
  return { base, root, outside, limit, reason }
}

test("team server: only inside the roots; at a root there's no way up; hidden folders and Zorel's data left out", () => {
  const { root, limit } = teamServer()
  const top = listFolders("~", root, limit)
  expect(top.dir).toBe(root)
  expect(top.parent).toBeNull() // the root: no way up
  expect(top.roots).toEqual([root])
  expect(top.folders.map((f) => f.name)).toEqual(["loja", "site", "site-link"]) // no .ssh, no .zorel, no link out
  expect(top.folders.find((f) => f.name === "loja")?.git).toBe(true)
  expect(listFolders(join(root, "site"), root, limit).parent).toBe(root)
  expect(listFolders(join(root, "site-link"), root, limit).dir).toBe(join(root, "site")) // a link inside: its real place
  expect(listFolders(undefined, root, limit).dir).toBe(root)
})

test("team server traversal: .., links out, look-alike names, hidden folders and other paths are refused", () => {
  const { base, root, outside, reason } = teamServer()
  expect(reason(join(root, ".."))).toBe("forbidden") // above the root
  expect(reason(`${root}/site/../../secret`)).toBe("forbidden") // .. through a folder inside
  expect(reason("~/../secret")).toBe("forbidden")
  expect(reason(join(root, "atalho"))).toBe("forbidden") // a link inside that leads out: not followed
  expect(reason(join(root, "atalho", "payroll"))).toBe("forbidden")
  expect(reason(outside)).toBe("forbidden")
  expect(reason(join(base, "home-evil"))).toBe("forbidden") // starts like the root, isn't inside it
  expect(reason(join(root, ".ssh"))).toBe("forbidden") // hidden
  expect(reason(join(root, ".ssh", "keys"))).toBe("forbidden")
  expect(reason(join(root, ".zorel", "runs"))).toBe("forbidden") // Zorel's data
  expect(reason("/etc")).toBe("forbidden")
  expect(reason(`${root}/site\0/../../secret`)).toBe("forbidden")
  expect(reason("site")).toBe("relative")
  // Outside the roots, a missing folder answers like an existing one: no probing what's on the disk.
  expect(reason(join(base, "secret", "nope"))).toBe("forbidden")
  expect(reason(join(root, "nope"))).toBe("missing") // inside: said plainly
})

test("team server: a project's folder by the listing's own rule, on its real path; a new one by its parent's (QA C1)", () => {
  const { base, root, outside, limit } = teamServer()
  for (const ok of [join(root, "site"), join(root, "site-link"), join(root, "novo"), join(root, "site", "src")]) expect([ok, folderAllowed(limit, ok)]).toEqual([ok, true])
  const refused = [
    join(root, "atalho"), // a link inside that leads out
    join(root, "atalho", "novo"), // a new folder under it: judged by where its parent really is
    outside,
    join(root, "..", "secret"),
    join(base, "home-evil"),
    join(root, ".ssh"),
    join(root, ".novo"), // a new hidden folder
    join(root, ".zorel", "runs"), // Zorel's data
    "/",
    "/etc",
    "site",
    `${root}/site\0`
  ]
  for (const bad of refused) expect([bad, folderAllowed(limit, bad)]).toEqual([bad, false])
  // The folder a project already has, written as stored or through a link that leads there.
  expect(sameFolder(join(root, "site"), join(root, "site"))).toBe(true)
  expect(sameFolder(join(root, "site-link"), join(root, "site"))).toBe(true)
  expect(sameFolder(join(root, "loja"), join(root, "site"))).toBe(false)
})

test("team server: a root that is a link is that root; no root left means nothing is listed", () => {
  const { base, root, limit, reason } = teamServer()
  // A path written through some other link isn't asked about (the listing only hands out real paths).
  expect(reason(join(base, "via-link", "site"))).toBe("forbidden")
  expect(listFolders(join(base, "via-link"), root, { roots: [join(base, "via-link")] }).dir).toBe(root) // a root that is a link
  expect(reason(root, { roots: [join(base, "gone")], hide: [] })).toBe("forbidden")
  // `~` when the home folder isn't allowed: the first root.
  expect(listFolders("~", join(base, "secret"), limit).dir).toBe(root)
})
