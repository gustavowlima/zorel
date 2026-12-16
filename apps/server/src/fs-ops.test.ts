import { expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createFile, inside, moveInto, osCommand, readText, renamePath, restore, trash, writeText } from "./fs-ops.ts"

const folder = () => {
  const root = mkdtempSync(join(tmpdir(), "zorel-fs-"))
  mkdirSync(join(root, "src"))
  writeFileSync(join(root, "src", "a.ts"), "a")
  writeFileSync(join(root, "b.ts"), "b")
  return root
}

test("paths can't leave the folder", () => {
  const root = folder()
  expect(() => inside(root, "../x")).toThrow()
  expect(() => inside(root, "/etc/passwd")).toThrow()
  expect(() => inside(root, "")).toThrow()
  expect(inside(root, "src/a.ts")).toBe(join(root, "src", "a.ts"))
})

test("new file (with folders), rename, move into a folder", () => {
  const root = folder()
  createFile(root, "lib/new/c.ts")
  expect(existsSync(join(root, "lib", "new", "c.ts"))).toBe(true)
  expect(() => createFile(root, "b.ts")).toThrow("already exists")
  renamePath(root, "b.ts", "bb.ts")
  expect(readFileSync(join(root, "bb.ts"), "utf8")).toBe("b")
  moveInto(root, ["bb.ts"], "src")
  expect(existsSync(join(root, "src", "bb.ts"))).toBe(true)
  expect(() => moveInto(root, ["src"], "src")).toThrow()
})

test("delete goes to the trash and undo brings it back", () => {
  const root = folder()
  const trashDir = mkdtempSync(join(tmpdir(), "zorel-trash-"))
  const id = trash(root, ["src/a.ts", "src", "b.ts"], trashDir) // a file inside a selected folder goes with it
  expect(existsSync(join(root, "src"))).toBe(false)
  restore(root, id, trashDir)
  expect(readFileSync(join(root, "src", "a.ts"), "utf8")).toBe("a")
  expect(readFileSync(join(root, "b.ts"), "utf8")).toBe("b")
})

test("the viewer reads text, not binaries", () => {
  const root = folder()
  writeFileSync(join(root, "img.bin"), new Uint8Array([137, 80, 0, 1]))
  expect(readText(root, "src/a.ts")).toEqual({ contents: "a", size: 1 })
  expect(readText(root, "img.bin").contents).toBeNull()
  expect(() => readText(root, "../x")).toThrow()
})

test("the editor saves a file it opened, inside the folder and only that", () => {
  const root = folder()
  expect(writeText(root, "src/a.ts", "export const a = 1\n")).toEqual({ size: 19 })
  expect(readFileSync(join(root, "src", "a.ts"), "utf8")).toBe("export const a = 1\n")
  expect(() => writeText(root, "../escape.ts", "x")).toThrow() // outside the folder
  expect(() => writeText(root, "src/new.ts", "x")).toThrow() // a new file is the "create" op
  expect(() => writeText(root, "src", "x")).toThrow() // a folder
})

test("open and reveal use each system's command", () => {
  expect(osCommand("reveal", "/p/a.ts", "darwin")).toEqual(["open", "-R", "/p/a.ts"])
  expect(osCommand("reveal", "C:\\p\\a.ts", "win32")).toEqual(["explorer", "/select,C:\\p\\a.ts"])
  expect(osCommand("open", "/p/a.ts", "linux")).toEqual(["xdg-open", "/p/a.ts"])
  expect(osCommand("open", "C:\\p\\a&calc", "win32")[0]).not.toBe("cmd") // & in a name is a command separator for cmd
})

test("git's own folder is changed only through git: its config names programs git runs", () => {
  const root = folder()
  mkdirSync(join(root, ".git"))
  writeFileSync(join(root, ".git", "config"), "[core]\n")
  symlinkSync(join(root, ".git"), join(root, "g"))
  const refused = "git keeps this folder"
  expect(() => createFile(root, ".git/hooks/pre-commit")).toThrow(refused)
  expect(() => createFile(root, "sub/.GIT/config")).toThrow(refused)
  expect(() => createFile(root, "g/hooks")).toThrow(refused) // a link that leads into it
  expect(() => writeText(root, ".git/config", "x")).toThrow(refused)
  expect(() => writeText(root, "g/config", "x")).toThrow(refused)
  expect(() => renamePath(root, "src", ".git")).toThrow(refused)
  expect(() => renamePath(root, ".git", "old")).toThrow(refused)
  expect(() => moveInto(root, ["b.ts"], ".git")).toThrow(refused)
  expect(() => moveInto(root, ["b.ts"], "g")).toThrow(refused)
  expect(() => trash(root, [".git"], mkdtempSync(join(tmpdir(), "zorel-trash-")))).toThrow(refused)
  expect(readText(root, ".git/config").contents).toBe("[core]\n") // reading stays
  createFile(root, ".gitignore")
})
