import { afterAll, beforeAll } from "bun:test"
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"

export const posix = process.platform !== "win32" // the fakes are scripts with a shebang
export const FAKE_CLAUDE = `#!/bin/sh\nexec "${process.execPath}" "${join(import.meta.dir, "fake-claude.ts")}" "$@"\n`

/** A temporary folder first on the PATH while a file's tests run, with these programs in it. */
export function onPath(programs: Record<string, string>): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "zorel-programs-")))
  const path = process.env.PATH
  beforeAll(() => {
    for (const [name, script] of Object.entries(programs)) {
      writeFileSync(join(dir, name), script)
      chmodSync(join(dir, name), 0o755)
    }
    process.env.PATH = `${dir}${delimiter}${path}`
  })
  afterAll(() => {
    process.env.PATH = path
    rmSync(dir, { recursive: true, force: true })
  })
  return dir
}

/** Whether a process ends within two seconds. */
export async function gone(pid: number): Promise<boolean> {
  if (!pid) throw new Error("no pid") // kill(0) would reach our own group
  for (let i = 0; i < 100; i++) {
    try {
      process.kill(pid, 0)
    } catch {
      return true
    }
    await Bun.sleep(20)
  }
  return false
}
