// Containment by real path: links inside a chat's folder that point outside are never followed out.
import { expect, test } from "bun:test"
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { createFile, inside, readText, renamePath, restore, trash, writeText } from "./fs-ops.ts"

const setup = () => {
  const base = mkdtempSync(join(tmpdir(), "zorel-link-"))
  const root = join(base, "chat")
  const out = join(base, "outside")
  mkdirSync(join(root, "src"), { recursive: true })
  mkdirSync(out)
  writeFileSync(join(out, "secret.txt"), "secret")
  writeFileSync(join(root, "src", "a.ts"), "a")
  return { root, out }
}

// Windows without the privilege refuses symlinkSync (EPERM); a junction stands in for a folder link there.
const link = (target: string, at: string, dir = false): boolean => {
  try {
    symlinkSync(target, at, dir && process.platform === "win32" ? "junction" : dir ? "dir" : "file")
    return true
  } catch (e) {
    if ((e as { code?: string }).code !== "EPERM") throw e
    console.warn(`skipped: no privilege to create a symlink here (${at})`)
    return false
  }
}

test("a link to an outside file can't be read or written through, and the outside file stays", () => {
  const { root, out } = setup()
  if (!link(join(out, "secret.txt"), join(root, "leak.txt"))) return
  expect(() => readText(root, "leak.txt")).toThrow("outside the folder")
  expect(() => writeText(root, "leak.txt", "pwned")).toThrow("outside the folder")
  expect(readFileSync(join(out, "secret.txt"), "utf8")).toBe("secret")
})

test("a link to an outside folder: files under it are refused, new files too", () => {
  const { root, out } = setup()
  if (!link(out, join(root, "ext"), true)) return
  expect(() => inside(root, "ext/secret.txt")).toThrow("outside the folder")
  expect(() => createFile(root, "ext/new.txt")).toThrow("outside the folder")
  expect(() => createFile(root, "ext/deep/new.txt")).toThrow("outside the folder")
  expect(existsSync(join(out, "new.txt"))).toBe(false)
})

test("a link resolving inside is allowed", () => {
  const { root } = setup()
  if (!link(join(root, "src", "a.ts"), join(root, "alias.ts"))) return
  expect(readText(root, "alias.ts").contents).toBe("a")
  if (!link(join(root, "src"), join(root, "srclink"), true)) return
  expect(readText(root, "srclink/a.ts").contents).toBe("a")
})

test("a dangling link is refused for reading and for creating through it", () => {
  const { root, out } = setup()
  if (!link(join(out, "nope.txt"), join(root, "dangling.txt"))) return
  expect(() => readText(root, "dangling.txt")).toThrow()
  expect(() => createFile(root, "dangling.txt")).toThrow("already exists")
  expect(existsSync(join(out, "nope.txt"))).toBe(false)
})

test("text escapes stay refused; a new file under a real subfolder is allowed", () => {
  const { root } = setup()
  expect(() => inside(root, "../outside/secret.txt")).toThrow("outside the folder")
  expect(() => inside(root, "src/../../outside/secret.txt")).toThrow("outside the folder")
  createFile(root, "src/new/b.ts")
  expect(existsSync(join(root, "src", "new", "b.ts"))).toBe(true)
})

test("rename and delete act on the link itself, never its target", () => {
  const { root, out } = setup()
  if (!link(join(out, "secret.txt"), join(root, "leak.txt"))) return
  renamePath(root, "leak.txt", "leak2.txt")
  expect(lstatSync(join(root, "leak2.txt")).isSymbolicLink()).toBe(true)
  const trashDir = mkdtempSync(join(tmpdir(), "zorel-trash-"))
  const id = trash(root, ["leak2.txt"], trashDir)
  expect(existsSync(join(out, "secret.txt"))).toBe(true)
  restore(root, id, trashDir)
  expect(lstatSync(join(root, "leak2.txt")).isSymbolicLink()).toBe(true)
  expect(readFileSync(join(out, "secret.txt"), "utf8")).toBe("secret")
})

test("a FIFO is refused at once (never hangs), for reading and writing", () => {
  if (process.platform === "win32") return console.warn("skipped: no mkfifo on Windows")
  const { root } = setup()
  Bun.spawnSync(["mkfifo", join(root, "pipe")])
  expect(() => readText(root, "pipe")).toThrow()
  expect(() => writeText(root, "pipe", "x")).toThrow()
})

test("the home's secret folders stay refused even inside the chat's folder", () => {
  const { root } = setup()
  const was = process.env.HOME
  process.env.HOME = root // a project opened at ~
  try {
    if (homedir() !== root) return console.warn("skipped: homedir() ignores HOME here")
    mkdirSync(join(root, ".ssh"))
    writeFileSync(join(root, ".ssh", "id_ed25519"), "key")
    expect(() => readText(root, ".ssh/id_ed25519")).toThrow("outside the folder")
    expect(readText(root, "src/a.ts").contents).toBe("a")
  } finally {
    process.env.HOME = was
  }
})

// A link swapped in after the check: the open by real path with O_NOFOLLOW refuses a link at the last step, but the
// swap itself can't be timed from a test; the residual race is documented in fs-ops.ts.
