// Builds native/whatsapp, the program that keeps a WhatsApp number linked (spec 065), next to the compiled server
// (dist/whatsapp), with its own license and the notices of what is really inside it: it is GPL-3.0, Zorel is not. Needs
// Go (the version in its go.mod) and no C compiler, so any machine builds for every system (ZOREL_PLATFORM, ZOREL_ARCH).
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const source = join(import.meta.dir, "../../../native/whatsapp")
const to = join(process.env.ZOREL_BUILD_DIR ?? join(import.meta.dir, "../dist"), "whatsapp")
const platform = process.env.ZOREL_PLATFORM ?? process.platform
const arch = process.env.ZOREL_ARCH ?? process.arch
const name = platform === "win32" ? "zorel-whatsapp.exe" : "zorel-whatsapp"

const target = { CGO_ENABLED: "0", GOOS: platform === "win32" ? "windows" : platform, GOARCH: arch === "x64" ? "amd64" : arch }

function go(args: string[], env: Record<string, string> = {}) {
  const p = Bun.spawnSync(["go", ...args], { cwd: source, env: { ...process.env, ...env }, stderr: "inherit" })
  if (p.exitCode !== 0) throw new Error(`go ${args[0]} failed`)
  return p.stdout.toString().trim()
}

rmSync(to, { recursive: true, force: true })
mkdirSync(to, { recursive: true })
go(["build", "-trimpath", "-ldflags", `-s -w -X main.version=${process.env.ZOREL_VERSION ?? "dev"}`, "-o", join(to, name), "."], target)

// The modules as the binary itself lists them, not as go.mod does: that one also names what only tests use.
const inside = go(["version", "-m", join(to, name)]).split("\n").map((line) => line.trim().split("\t")).filter(([kind]) => kind === "dep")
const texts = [`What is inside ${name}, and under which terms.\n`, notice("The Go standard library and runtime", go(["env", "GOROOT"]))]
for (const [, path, moduleVersion] of inside) texts.push(notice(`${path} ${moduleVersion}`, go(["list", "-m", "-f", "{{.Dir}}", path!])))
writeFileSync(join(to, "NOTICES.txt"), texts.join("\n"))
copyFileSync(join(source, "LICENSE"), join(to, "LICENSE"))
console.info(`${name} (${platform}-${arch}) with ${inside.length} modules in ${to}`)

function notice(title: string, dir: string) {
  const files = readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice|patents)/i.test(f) && !/\.go$/.test(f)).sort()
  if (!files.some((f) => /^(licen[cs]e|copying)/i.test(f))) throw new Error(`${title} has no license file: read its terms before shipping it`)
  return `${"=".repeat(80)}\n${title}\n${"=".repeat(80)}\n\n${files.map((f) => readFileSync(join(dir, f), "utf8").trim()).join("\n\n")}\n`
}
