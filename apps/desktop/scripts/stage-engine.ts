// Stages the engine the packaged app starts (engine_process.rs Launch::packaged) into src-tauri/engine, which
// tauri.conf.json bundles as resources: the compiled server, the migrations, playwright-core, onnxruntime-node and the
// licenses. Builds for this machine; run by `bun run desktop:build` before `tauri build`.
import { cpSync, mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "../../..")
const stage = join(import.meta.dir, "../src-tauri/engine")

async function sh(cmd: string[], env: Record<string, string> = {}) {
  const p = Bun.spawn(cmd, { cwd: root, env: { ...process.env, ...env }, stdout: "inherit", stderr: "inherit" })
  if ((await p.exited) !== 0) throw new Error(`${cmd.join(" ")} failed`)
}

rmSync(stage, { recursive: true, force: true })
mkdirSync(stage, { recursive: true })
const env = { ZOREL_BUILD_DIR: stage }
for (const step of ["server", "playwright", "onnx", "sherpa"]) await sh(["bun", `apps/server/scripts/${step}.ts`], env)
cpSync(join(root, "apps/server/drizzle"), join(stage, "drizzle"), { recursive: true })
for (const f of ["LICENSE", "NOTICE"]) cpSync(join(root, f), join(stage, f))
await sh(["bun", "scripts/third-party-licenses.ts", join(stage, "THIRD_PARTY_LICENSES.md")])
console.info(`engine staged in ${stage}`)
