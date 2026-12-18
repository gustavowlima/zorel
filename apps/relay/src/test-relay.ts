// A test helper: the Workers relay running in Miniflare on a free loopback port, for the server's own tests. It is not
// part of the deployed Worker (bun test skips files without the .test suffix).
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Miniflare } from "miniflare"

export async function startRelay(bindings: Record<string, string> = {}): Promise<{ url: string; mf: Miniflare; dispose: () => Promise<void> }> {
  const out = mkdtempSync(join(tmpdir(), "relay-worker-"))
  const built = await Bun.build({ entrypoints: [join(import.meta.dir, "worker.ts")], target: "browser", format: "esm", external: ["cloudflare:workers"], outdir: out })
  if (!built.success) throw new Error(built.logs.map(String).join("\n"))
  const mf = new Miniflare({
    modules: true,
    modulesRoot: out,
    scriptPath: built.outputs[0]!.path,
    compatibilityDate: "2026-08-06",
    compatibilityFlags: ["nodejs_compat"],
    durableObjects: { ROOM: "Room" },
    bindings,
    port: 0
  })
  const url = (await mf.ready).toString().replace(/\/$/, "")
  return { url, mf, dispose: () => mf.dispose() }
}
