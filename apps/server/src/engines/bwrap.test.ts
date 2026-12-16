import { afterAll, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { bwrapPath, dataFence } from "./bwrap.ts"
import { real, reachOf } from "./fs-scope.ts"

const data = real(mkdtempSync(join(tmpdir(), "zorel-fence-")))
const reach = reachOf(data, "c", "a1")
const cwd = join(data, "runs", "c")
const codexHome = join(data, "accounts", "mine")
const other = join(data, "accounts", "other")
for (const d of [reach.workDir, cwd, codexHome, other]) mkdirSync(d, { recursive: true })
for (const f of [join(data, "vault.key"), join(other, "auth.json"), join(codexHome, "auth.json")]) writeFileSync(f, "planted")
afterAll(() => rmSync(data, { recursive: true, force: true }))
const o = { cwd, reach, access: "workspace" as const, codexHome }

test("installed isn't enough: a bwrap that can't start a sandbox counts as none", () => {
  expect(bwrapPath(() => null, "linux")).toBeUndefined()
  expect(bwrapPath(() => Bun.which("false"), "linux")).toBeUndefined()
  expect(bwrapPath(() => "/usr/bin/bwrap", "darwin")).toBeUndefined()
})

test("Codex's fence hides Zorel's data folder and opens only this turn's folders in it", () => {
  expect(dataFence(o, null)).toBeUndefined()
  const args = dataFence(o, "/usr/bin/bwrap")!.join(" ")
  expect(args).toContain(`--tmpfs ${data} `)
  for (const open of [cwd, codexHome, reach.workDir]) expect(args).toContain(`--bind ${open} ${open}`)
  expect(args).not.toContain(other)
  expect(args).not.toContain(join(homedir(), ".ssh")) // the rest is Codex's own sandbox
})

test.skipIf(!bwrapPath())("Codex's fence, for real: the vault's key and other accounts aren't there; its own folders are", () => {
  const run = (script: string) => Bun.spawnSync([...dataFence(o)!, "/bin/sh", "-c", script]).stdout.toString()
  expect(run(`cat ${data}/vault.key ${other}/auth.json; echo end`)).toBe("end\n")
  expect(run(`cat ${codexHome}/auth.json; echo x > ${cwd}/made && cat ${cwd}/made`)).toBe("plantedx\n")
})
