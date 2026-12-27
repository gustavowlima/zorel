// The server's update from the app, tried for real on a throwaway Linux machine with systemd and Docker
// (.github/workflows/server-update.yml): never on one in use, it installs and removes Zorel. Three releases of this code:
// 0.0.1 is installed by the wizard, 0.0.2 is asked for with `zorel update` and takes its place, 0.0.3 doesn't start and is undone.
//   bun apps/server/scripts/try-update.ts build                   the releases, in dist/try (a key made for this)
//   sudo … bun apps/server/scripts/try-update.ts direct|docker
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

const root = join(import.meta.dir, "../../..")
const out = join(root, "dist/try")
const PORT = 8099
const REGISTRY = "localhost:5000/zorel"
const NAME = "zorel-server-linux-x64.tar.gz"
const [mode = ""] = Bun.argv.slice(2)

async function sh(cmd: string[], env: Record<string, string> = {}, cwd = root) {
  const p = Bun.spawn(cmd, { cwd, env: { ...process.env, ...env }, stdout: "pipe", stderr: "inherit" })
  const text = (await new Response(p.stdout).text()).trim()
  if ((await p.exited) !== 0) throw new Error(`${cmd.join(" ")} failed: ${text.slice(-2000)}`)
  return text
}
const until = async (what: string, ok: () => boolean | Promise<boolean>, seconds = 300) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await Bun.sleep(500)) if (await ok()) return console.info(`ok: ${what}`)
  throw new Error(`timed out: ${what}`)
}

async function build() {
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const key = join(out, "key")
  const tauri = join(root, "apps/desktop")
  await sh(["bunx", "tauri", "signer", "generate", "--ci", "-w", key], {}, tauri)
  const pubkey = readFileSync(`${key}.pub`, "utf8").trim()
  await sh(["bun", "apps/server/scripts/release-linux.ts", "--arch", "x64"], { ZOREL_VERSION: "v0.0.1", ZOREL_UPDATE_PUBKEY: pubkey })
  await sh(["docker", "build", "-t", `${REGISTRY}:0.0.2`, "--build-arg", "VERSION=0.0.2", "."])
  for (const version of ["0.0.1", "0.0.2", "0.0.3"]) {
    const dir = join(out, version)
    mkdirSync(dir)
    await sh(["tar", "-xzf", join(root, "dist", NAME), "-C", dir])
    if (version === "0.0.1") continue
    const bundle = join(dir, "zorel-server")
    await sh(["bun", "apps/server/scripts/server.ts"], { ZOREL_VERSION: `v${version}`, ZOREL_UPDATE_PUBKEY: pubkey, ZOREL_BUILD_DIR: bundle, ZOREL_TARGET: "bun-linux-x64" })
    let image = `${REGISTRY}:0.0.2`
    if (version === "0.0.3") {
      // A release whose server doesn't start: a database change that fails, after the ones before it were made.
      const broken = "20990101000000_broken/migration.sql"
      for (const drizzle of [join(bundle, "drizzle"), join(out, "broken/drizzle")]) {
        mkdirSync(join(drizzle, dirname(broken)), { recursive: true })
        writeFileSync(join(drizzle, broken), "ALTER TABLE nowhere ADD COLUMN x TEXT;\n")
      }
      writeFileSync(join(out, "broken/Dockerfile"), `FROM ${image}\nCOPY drizzle /app/apps/server/drizzle\n`)
      image = `${REGISTRY}:0.0.3`
      await sh(["docker", "build", "-t", image, join(out, "broken")])
    }
    await sh(["docker", "push", image])
    const digest = (await sh(["docker", "image", "inspect", "-f", "{{range .RepoDigests}}{{println .}}{{end}}", image])).split("\n").find((d) => d.startsWith(`${REGISTRY}@`))
    if (!digest) throw new Error(`${image} has no digest`)
    await sh(["tar", "-czf", join(dir, NAME), "-C", dir, "zorel-server"])
    rmSync(bundle, { recursive: true })
    writeFileSync(join(dir, "SHA256SUMS"), `${new Bun.CryptoHasher("sha256").update(await Bun.file(join(dir, NAME)).bytes()).digest("hex")}  ${NAME}\n${"0".repeat(64)}  zorel-server-linux-arm64.tar.gz\n`)
    writeFileSync(join(dir, "server.json"), await sh(["bun", "apps/server/scripts/server-feed.ts", `v${version}`, join(dir, "SHA256SUMS"), digest]))
    await sh(["bunx", "tauri", "signer", "sign", "-f", key, join(dir, "server.json")], { TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "" }, tauri)
  }
}

/** The wizard, answered as a person does; closed once it has turned the update on. */
async function install(method: "direct" | "docker") {
  let screen = ""
  const p = Bun.spawn([join(out, "0.0.1/zorel-server/zorel-server"), "setup", "--lang", "en"], {
    env: { ...process.env, TERM: "xterm-256color" },
    terminal: { cols: 120, rows: 40, data: (_t, data) => { process.stdout.write(data); screen += new TextDecoder().decode(data) } }
  })
  const answer = async (question: string, ...keys: string[]) => {
    await until(question, () => screen.includes(question), 900)
    for (const key of keys) {
      await Bun.sleep(300)
      p.terminal!.write(key)
    }
  }
  const DOWN = "\x1b[B"
  await answer("How will your team reach this server?", DOWN, DOWN, DOWN, "\r")
  await answer("The address people open", "https://zorel.example.com", "\r")
  await answer("How should it be installed?", ...(method === "direct" ? [DOWN] : []), "\r")
  await answer("Install now?", "\r")
  await answer("How do you want to create the first owner's account?", "\x03") // asked last, with the update already on
  await p.exited
}

async function tryIt(method: "direct" | "docker") {
  const status = () => (existsSync("/var/lib/zorel-update/status.json") ? (JSON.parse(readFileSync("/var/lib/zorel-update/status.json", "utf8")) as { state: string; version: string | null; reason: string | null }) : undefined)
  const installed = () => (JSON.parse(readFileSync("/etc/zorel/setup.json", "utf8")) as { version?: string }).version
  const answers = async () => (await fetch("http://127.0.0.1:4317/api/server").catch(() => undefined))?.ok ?? false
  const ask = method === "direct"
    ? ["runuser", "-u", "zorel", "--", "touch", "/var/lib/zorel/data/update-request"]
    : ["docker", "exec", "zorel", "touch", "/data/update-request"] // as the server's own user
  const served = join(out, "latest")
  const server = Bun.serve({ port: PORT, hostname: "127.0.0.1", idleTimeout: 120, fetch: async (req) => {
    const file = Bun.file(join(served, new URL(req.url).pathname))
    return (await file.exists()) ? new Response(file) : new Response(null, { status: 404 })
  } })
  const release = (version: string) => { rmSync(served, { recursive: true, force: true }); cpSync(join(out, version), `${served}.new`, { recursive: true }); renameSync(`${served}.new`, served) }
  const update = async (state: string, version: string) => {
    await sh(ask)
    await until(`${version}: ${state}`, () => status()?.state === state && status()?.version === version, 900)
    await until("the update service is at rest", async () => (await sh(["systemctl", "show", "-p", "ActiveState", "--value", "zorel-update.service"])) === "inactive", 600)
    await until("Zorel answers", answers, 60)
  }

  await install(method)
  if (status()?.state !== "idle" || installed() !== "0.0.1") throw new Error(`the update isn't on: ${JSON.stringify(status())}, ${installed()}`)
  mkdirSync("/etc/systemd/system/zorel-update.service.d", { recursive: true })
  writeFileSync("/etc/systemd/system/zorel-update.service.d/try.conf", `[Service]\nEnvironment=ZOREL_RELEASES=http://127.0.0.1:${PORT}\n`)
  await sh(["systemctl", "daemon-reload"])

  // By the `zorel` command, which waits for the end and says it; the ones after are asked for as the app does.
  release("0.0.2")
  const said = await sh(["zorel", "update"])
  if (!said.includes("Zorel is now on 0.0.2.") || installed() !== "0.0.2") throw new Error(`zorel update: ${said}; installed: ${installed()}`)
  if (!(await sh(["zorel", "update"])).includes("already on the latest version (0.0.2)")) throw new Error("zorel update, with nothing newer")
  const now = await sh(["runuser", "-u", "nobody", "--", "zorel", "status"]) // anyone on the machine may
  if (!now.startsWith("Zorel 0.0.2 · running")) throw new Error(`zorel status: ${now}`)
  if (!(await sh(["zorel", "logs"]))) throw new Error("zorel logs is empty")
  console.info(`ok: the zorel command\n${now}`)

  release("0.0.3")
  await update("undone", "0.0.3")
  console.info(`why, as told: ${status()?.reason}`)
  if (!status()?.reason?.includes("nowhere")) throw new Error("the reason isn't what the new version said")
  if (installed() !== "0.0.2") throw new Error(`installed: ${installed()}`)

  // Changed after it was signed: refused before anything is downloaded.
  writeFileSync(join(served, "server.json"), readFileSync(join(served, "server.json"), "utf8").replace("0.0.3", "0.0.4"))
  await sh(ask)
  await until("a release changed after it was signed is refused", () => status()?.state === "failed" && !!status()?.reason?.includes("isn't signed"), 60)
  await until("Zorel answers", answers, 60)
  server.stop(true)
}

if (mode === "build") await build()
else if (mode === "direct" || mode === "docker") await tryIt(mode)
else throw new Error("build, direct or docker")
process.exit(0)
