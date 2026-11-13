import { describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { cloneRepo, cloneTarget, gitClone, isInternal, repoName, repoProblem, targetProblem } from "./clone.ts"

describe("cloning a project's repository", () => {
  test("what an address may be, here and on a team server", () => {
    expect(repoProblem("https://github.com/me/zorel.git", true)).toBeNull()
    expect(repoProblem("https://gitlab.example.com/team/app", true)).toBeNull()
    expect(repoProblem("git@github.com:me/zorel.git", false)).toBeNull()
    expect(repoProblem("ssh://git@github.com/me/zorel.git", false)).toBeNull()
    expect(repoProblem("git@github.com:me/zorel.git", true)).toContain("https")
    expect(repoProblem("file:///etc", false)).not.toBeNull()
    expect(repoProblem("ext::sh -c touch% /tmp/x", false)).not.toBeNull()
    expect(repoProblem("/srv/repos/app", false)).not.toBeNull()
    expect(repoProblem("http://github.com/me/zorel", false)).not.toBeNull()
    expect(repoProblem("https://me:token@github.com/me/zorel", false)).toContain("password")
  })
  test("internal addresses are refused on a server", () => {
    for (const ip of ["10.0.0.5", "127.0.0.1", "169.254.169.254", "172.20.1.1", "192.168.1.10", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) expect(isInternal(ip)).toBe(true)
    for (const ip of ["140.82.112.3", "8.8.8.8", "2606:4700::1111", "172.32.0.1"]) expect(isInternal(ip)).toBe(false)
  })
  test("the folder: named after the repository unless one is given, new or empty, never home or data", () => {
    const home = mkdtempSync(join(tmpdir(), "zorel-clone-home-"))
    expect(repoName("https://github.com/me/My App.git")).toBe("my-app")
    expect(repoName("git@github.com:me/zorel.git")).toBe("zorel")
    expect(cloneTarget(null, "https://github.com/me/zorel.git", home)).toBe(join(home, "zorel"))
    expect(cloneTarget("~/work/x", "https://github.com/me/zorel", home)).toBe(join(home, "work/x"))
    const data = join(home, "data")
    mkdirSync(data)
    expect(targetProblem(join(home, "zorel"), data, home)).toBeNull()
    expect(targetProblem(home, data, home)).not.toBeNull()
    expect(targetProblem(join(data, "x"), data, home)).not.toBeNull()
    expect(targetProblem(join(home, "missing", "x"), data, home)).toContain("doesn't exist")
    mkdirSync(join(home, "full"))
    writeFileSync(join(home, "full", "a"), "")
    expect(targetProblem(join(home, "full"), data, home)).toContain("isn't empty")
  })
  test("a clone lands in the folder; a failed one leaves nothing", async () => {
    const root = mkdtempSync(join(tmpdir(), "zorel-clone-"))
    const src = join(root, "src")
    mkdirSync(src)
    const git = (args: string[], cwd = src) => Bun.spawnSync(["git", ...args], { cwd, env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } })
    git(["init", "-q"])
    writeFileSync(join(src, "README.md"), "hi")
    git(["add", "."])
    git(["commit", "-qm", "first"])
    const dataDir = join(root, "data")
    // file:// only because the test allows it; the app never does (cloneRepo refuses it before git runs).
    const ok = await gitClone(`file://${src}`, join(root, "dest"), "file")
    expect(ok).toEqual({ path: expect.stringContaining("dest") })
    expect(existsSync(join(root, "dest", "README.md"))).toBe(true)
    expect(await cloneRepo(`file://${src}`, join(root, "dest2"), { server: false, dataDir })).toEqual({ error: expect.any(String) })
    const refused = await gitClone(`file://${src}`, join(root, "dest2"), "https:ssh") // git itself refuses it too
    expect("error" in refused).toBe(true)
    expect(existsSync(join(root, "dest2"))).toBe(false)
    mkdirSync(join(root, "empty"))
    const failed = await cloneRepo("https://127.0.0.1:1/none.git", join(root, "empty"), { server: false, dataDir })
    expect("error" in failed).toBe(true)
    expect(readdirSync(join(root, "empty"))).toEqual([])
  })
})
