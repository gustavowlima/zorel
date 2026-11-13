// The Linux server release (curl -fsSL https://zorel.dev/server | sh): for x64 and arm64, built from any machine (Bun
// compiles for another system; onnxruntime-node ships every platform's binary):
//   dist/zorel-server-linux-<arch>.tar.gz  zorel-server/ with the compiled server (whose `setup` is the wizard), the
//                                          web app, the migrations, playwright-core and onnxruntime-node (the layout
//                                          src/setup/plan.ts envFile reads)
//   dist/SHA256SUMS                        what the bootstrap checks the download against
// Needs the web app built first (bun run build). `--arch x64` builds one.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "../../..")
const dist = join(root, "dist")
const archs = process.argv.includes("--arch") ? [process.argv[process.argv.indexOf("--arch") + 1]!] : ["x64", "arm64"]

async function sh(cmd: string[], env: Record<string, string> = {}) {
  const p = Bun.spawn(cmd, { cwd: root, env: { ...process.env, ...env }, stdout: "inherit", stderr: "inherit" })
  if ((await p.exited) !== 0) throw new Error(`${cmd.join(" ")} failed`)
}

if (!existsSync(join(root, "apps/web/dist/index.html"))) throw new Error("build the web app first: bun run build")
mkdirSync(dist, { recursive: true })
for (const arch of archs) {
  const target = `bun-linux-${arch}`
  const stage = join(dist, `stage-${arch}`)
  const dir = join(stage, "zorel-server")
  rmSync(stage, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const env = { ZOREL_BUILD_DIR: dir, ZOREL_TARGET: target, ZOREL_PLATFORM: "linux", ZOREL_ARCH: arch }
  await sh(["bun", "apps/desktop/scripts/server.ts"], env)
  await sh(["bun", "apps/desktop/scripts/playwright.ts"], env)
  await sh(["bun", "apps/desktop/scripts/onnx.ts"], env)
  cpSync(join(root, "apps/web/dist"), join(dir, "web"), { recursive: true })
  cpSync(join(root, "apps/server/drizzle"), join(dir, "drizzle"), { recursive: true })
  for (const f of ["LICENSE", "NOTICE"]) if (existsSync(join(root, f))) cpSync(join(root, f), join(dir, f))
  // macOS's tar adds its own metadata (xattrs, ._ files) that GNU tar then warns about: none of it.
  const plain = process.platform === "darwin" ? ["--no-xattrs", "--no-mac-metadata"] : []
  await sh(["tar", ...plain, "-czf", join(dist, `zorel-server-linux-${arch}.tar.gz`), "-C", stage, "zorel-server"], { COPYFILE_DISABLE: "1" })
  rmSync(stage, { recursive: true, force: true })
}

const sums: string[] = []
for (const f of readdirSync(dist).filter((f) => f.startsWith("zorel-")).sort()) {
  sums.push(`${new Bun.CryptoHasher("sha256").update(await Bun.file(join(dist, f)).bytes()).digest("hex")}  ${f}`)
}
writeFileSync(join(dist, "SHA256SUMS"), `${sums.join("\n")}\n`)
console.info(`dist/: ${readdirSync(dist).join(", ")}`)
