import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

// install.sh is POSIX sh, for macOS and Linux; the Windows leg of this suite has no sh to run it with.
const SCRIPT = resolve(import.meta.dir, "install.sh")
const posix = process.platform !== "win32"

// The copy CI publishes: ci.yml's desktop-release runs sed "s|__ZOREL_UPDATE_URL__|<feed>|" on every line, once per line.
async function published(feed: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "zorel-install-"))
  const path = join(dir, "install.sh")
  const lines = (await readFile(SCRIPT, "utf8")).split("\n")
  await writeFile(path, lines.map((line) => line.replace("__ZOREL_UPDATE_URL__", feed)).join("\n"))
  return path
}

const body = (name: string) => `contents of ${name}\n`
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex")

// A feed that serves any file the installer asks for, with its checksum file beside it.
function feed() {
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const name = new URL(req.url).pathname.slice(1)
      if (name.endsWith(".sha256")) {
        const file = name.slice(0, -".sha256".length)
        return new Response(`${sha256(body(file))}  ${file}\n`)
      }
      return new Response(body(name))
    },
  })
}

async function run(script: string, env: Record<string, string>) {
  const proc = Bun.spawn(["sh", script], {
    env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: process.env.HOME ?? "/tmp", LANG: "C", LC_ALL: "", ...env },
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()])
  return { code: await proc.exited, output: stdout + stderr }
}

describe("install.sh", () => {
  test.skipIf(!posix)("the copy CI publishes checks its own feed's downloads, and does not refuse its address", async () => {
    const server = feed()
    try {
      const script = await published(`http://127.0.0.1:${server.port}`)
      const { code, output } = await run(script, { ZOREL_DRY_RUN: "1" })
      expect(output).not.toContain("has no address")
      expect(output).toContain("nothing was installed")
      expect(code).toBe(0)
    } finally {
      server.stop(true)
    }
  })

  test.skipIf(!posix)("the repository copy, with its placeholder, refuses to run without an address", async () => {
    const { code, output } = await run(SCRIPT, { ZOREL_DRY_RUN: "1" })
    expect(output).toContain("has no address")
    expect(code).toBe(1)
  })
})
