// What the setup wizard does to the machine (setup/main.ts asks, this acts): commands, downloads, files, services.
// Every step either finishes or throws with what went wrong; nothing is left half-written on purpose (a direct install
// swaps the new program in with one rename).
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { capture } from "../proc.ts"
import {
  type Access,
  APPARMOR,
  apparmorProfile,
  CADDY_UNIT,
  CONTAINER,
  caddyUnitFile,
  checksumFor,
  DATA,
  HOME,
  HOME_VOLUME,
  IMAGE,
  dockerRunArgs,
  ETC,
  envFile,
  envOf,
  type Installed,
  languageOf,
  type Method,
  OPT,
  PORT,
  PROFILE,
  REPO,
  sandboxProbe,
  tailscaleUrl,
  UNIT,
  unitFile,
  VOLUME
} from "./plan.ts"

export type Ran = { ok: boolean; out: string }

/** Runs a command; `show` passes it the terminal (a sign-in link the person must see), else its output is kept. */
export async function run(cmd: string[], opts: { show?: boolean; env?: Record<string, string> } = {}): Promise<Ran> {
  const env = { ...process.env, ...opts.env }
  if (opts.show) return { ok: (await Bun.spawn(cmd, { stdio: ["inherit", "inherit", "inherit"], env }).exited) === 0, out: "" }
  const r = await capture(cmd, { env })
  return { ok: r.code === 0, out: (r.out + r.err).trim() }
}

export async function must(cmd: string[], opts?: Parameters<typeof run>[1]): Promise<string> {
  const r = await run(cmd, opts)
  if (!r.ok) throw new Error(`${cmd.join(" ")}: ${r.out.split("\n").slice(-3).join(" ") || "failed"}`)
  return r.out
}

export const hasSystemd = () => existsSync("/run/systemd/system")
export const hasDocker = async () => !!Bun.which("docker") && (await run(["docker", "info"])).ok
/** Docker, by its own official installer (which also turns it on). */
export async function installDocker() {
  await must(["sh", "-c", "curl -fsSL https://get.docker.com | sh"])
  if (!(await hasDocker())) throw new Error("docker info")
}
export const isRoot = () => process.getuid?.() === 0

/** The settings the service runs with (a direct install's file, or the container's own) and the language to speak. */
export function serviceEnv(): { env: Record<string, string | undefined>; language: Installed["language"] } {
  const file = join(ETC, "zorel.env")
  const saved = existsSync(file) ? envOf(readFileSync(file, "utf8")) : {}
  return { env: { ...saved, ...process.env }, language: languageOf(process.env) ?? languageOf(saved) ?? "en" }
}

const SAVED = join(ETC, "setup.json")
export function installed(): Installed | undefined {
  try {
    return JSON.parse(readFileSync(SAVED, "utf8")) as Installed
  } catch {
    return undefined
  }
}
function remember(i: Installed) {
  mkdirSync(ETC, { recursive: true })
  writeFileSync(SAVED, `${JSON.stringify(i, null, 2)}\n`)
}

/** Downloads `url` to `to`; checked against `sha256` when given (a release's SHA256SUMS). */
async function download(url: string, to: string, sha256?: string) {
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(15 * 60_000) })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  const bytes = new Uint8Array(await res.arrayBuffer())
  if (sha256 && new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== sha256) throw new Error("checksum")
  await Bun.write(to, bytes)
}

const releaseFile = (name: string) => `https://github.com/${REPO}/releases/latest/download/${name}`

/** Where this program runs from, when that is an unpacked server bundle (the bootstrap's download): installed as is. */
function ownBundle(): string | undefined {
  const dir = dirname(process.execPath)
  return dir !== OPT && existsSync(join(dir, "drizzle")) && existsSync(join(dir, "playwright-core")) ? dir : undefined
}

/**
 * The server bundle to install: `--bundle` (a folder, a .tar.gz or its URL), else the one this program came in,
 * else the latest release's, checked against its SHA256SUMS.
 */
export async function fetchBundle(arch: string, from: string | undefined, work: string): Promise<string> {
  const to = join(work, "zorel-server.tar.gz")
  if (from && existsSync(from)) return from
  if (from) {
    await download(from, to)
    return to
  }
  const own = ownBundle()
  if (own) return own
  const name = `zorel-server-linux-${arch}.tar.gz`
  const sums = await fetch(releaseFile("SHA256SUMS")).then((r) => (r.ok ? r.text() : ""))
  const sha = checksumFor(sums, name)
  if (!sha) throw new Error("checksum")
  await download(releaseFile(name), to, sha)
  return to
}

const FRESH = `${OPT}.new`
/** Unpacks the bundle (a folder or a .tar.gz) beside the program in use, which keeps running. */
export async function unpackProgram(bundle: string) {
  rmSync(FRESH, { recursive: true, force: true })
  mkdirSync(FRESH, { recursive: true })
  if (statSync(bundle).isDirectory()) await must(["cp", "-a", `${bundle}/.`, FRESH])
  else await must(["tar", "-xzf", bundle, "-C", FRESH, "--strip-components=1"])
  if (!existsSync(join(FRESH, "zorel-server"))) throw new Error("the bundle has no zorel-server")
  await must(["chown", "-R", "root:root", FRESH]) // never whoever built the bundle: that number may be a person here
}

/** Puts the unpacked program in /opt/zorel with one rename, with the Caddy (installed apart) found in `from`. */
export function placeProgram(from: string = OPT) {
  if (existsSync(join(from, "caddy"))) cpSync(join(from, "caddy"), join(FRESH, "caddy"))
  rmSync(OPT, { recursive: true, force: true })
  renameSync(FRESH, OPT)
}

/** The `zorel` system user, whose home is the data folder. */
export async function ensureUser() {
  if (!(await run(["id", "zorel"])).ok) await must(["useradd", "--system", "--home-dir", HOME, "--create-home", "--shell", "/usr/sbin/nologin", "zorel"])
  mkdirSync(DATA, { recursive: true })
  await must(["chown", "-R", "zorel:zorel", HOME])
  await must(["chmod", "700", HOME])
}

/** The system libraries the agents' headless Chromium needs (Playwright knows them per distribution). */
export async function browserDeps(): Promise<Ran> {
  return run([join(OPT, "zorel-server"), join(OPT, "playwright-core", "cli.js"), "install-deps", "chromium-headless-shell"], { env: { BUN_BE_BUN: "1" } })
}

/** The agents' sandbox (bubblewrap, socat). Best effort: without it the server runs and says what is held back. */
export async function sandboxDeps(): Promise<Ran> {
  const manager = ["apt-get", "dnf", "zypper"].find((m) => Bun.which(m))
  return manager ? run([manager, "install", "-y", "bubblewrap", "socat"]) : { ok: false, out: "bubblewrap, socat" }
}

/** Removes a container and, when it came from the registry, its image: gigabytes a version. One built here stays. */
export async function dropContainer(name: string) {
  const image = await run(["docker", "inspect", "-f", "{{.Image}}", name])
  await run(["docker", "rm", "-f", name])
  if (!image.ok) return
  const from = await run(["docker", "image", "inspect", "-f", "{{.RepoDigests}}", image.out])
  if (from.out.includes(IMAGE.split(":")[0]!)) await run(["docker", "rmi", image.out]) // refused while another container uses it
}

/** Whether the agents' sandbox starts here. In a direct install AppArmor may be what stops it: allowed, and tried again. */
export async function trySandbox(method: Method): Promise<Ran> {
  const tried = await run(sandboxProbe(method))
  if (tried.ok || method === "docker" || !(await loadProfile(method))) return tried
  const again = await run(sandboxProbe(method))
  if (!again.ok) await dropProfile() // it changed nothing: not left behind
  return again
}

/** Loads Zorel's AppArmor profile where the system refuses user namespaces; false where that isn't needed, or fails. */
async function loadProfile(method: Method): Promise<boolean> {
  const restricted = "/proc/sys/kernel/apparmor_restrict_unprivileged_userns"
  if (!existsSync(restricted) || readFileSync(restricted, "utf8").trim() !== "1" || !Bun.which("apparmor_parser")) return false
  writeFileSync(APPARMOR, apparmorProfile(method))
  const loaded = await run(["apparmor_parser", "-r", APPARMOR])
  if (!loaded.ok) rmSync(APPARMOR, { force: true })
  return loaded.ok
}
async function dropProfile() {
  if (!existsSync(APPARMOR)) return
  await run(["apparmor_parser", "-R", APPARMOR])
  rmSync(APPARMOR, { force: true })
}

/** `pair` and `signin` run as zorel and read the settings; only root changes them. */
export async function ownEnv() {
  chmodSync(join(ETC, "zorel.env"), 0o640)
  await must(["chown", "root:zorel", join(ETC, "zorel.env")])
}

/** The env file, the unit, and the service on. */
export async function startDirect(url: string, language: Installed["language"]) {
  mkdirSync(ETC, { recursive: true })
  writeFileSync(join(ETC, "zorel.env"), envFile(url, "direct", language))
  await ownEnv()
  writeFileSync(UNIT, unitFile())
  await must(["systemctl", "daemon-reload"])
  await must(["systemctl", "enable", "zorel"])
  await must(["systemctl", "restart", "zorel"])
}

/** The image on this machine. One given by hand (--image) may have been built here: used as it is. */
export async function pullImage(image: string = IMAGE) {
  if (image === IMAGE || !(await run(["docker", "image", "inspect", image])).ok) await must(["docker", "pull", image])
}

export async function runContainer(url: string, image: string = IMAGE, language: Installed["language"]) {
  const profile = (await loadProfile("docker")) ? PROFILE : undefined // before the container: it starts inside it
  await run(["docker", "rm", "-f", CONTAINER])
  await must(["docker", ...dockerRunArgs(url, image, language, profile)])
}

// The access ways run on this host and point at 127.0.0.1:PORT, whichever way Zorel itself was installed.
// ponytail: cloudflared and Caddy come from their official GitHub releases over HTTPS, without a second checksum;
// pin and check them if a release ever ships them inside Zorel's own bundle.
const goArch = (arch: string) => (arch === "arm64" ? "arm64" : "amd64")

async function setupCloudflare(token: string, arch: string) {
  if (!Bun.which("cloudflared")) {
    const to = "/usr/local/bin/cloudflared"
    await download(`https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${goArch(arch)}`, to)
    chmodSync(to, 0o755)
  }
  await run(["cloudflared", "service", "uninstall"]) // a token changed since: the service is made again
  await must(["cloudflared", "service", "install", token])
}

/** Tailscale's own installer when missing, then this machine on the tailnet (the person opens the link it prints). */
export async function setupTailscale(): Promise<string> {
  if (!Bun.which("tailscale")) await must(["sh", "-c", "curl -fsSL https://tailscale.com/install.sh | sh"])
  const status = await run(["tailscale", "status", "--json"])
  if (!status.ok || !status.out.includes('"BackendState": "Running"')) await must(["tailscale", "up"], { show: true })
  await must(["tailscale", "serve", "--bg", String(PORT)], { show: true }) // the first time it may show a link that turns HTTPS on
  const url = tailscaleUrl(await must(["tailscale", "status", "--json"]))
  if (!url) throw new Error("tailscale status has no name for this machine")
  return url
}

async function setupCaddy(host: string, arch: string) {
  mkdirSync(OPT, { recursive: true })
  await ensureUser() // Caddy runs as zorel too (with the right to bind 80/443), in a Docker install as well
  const bin = join(OPT, "caddy")
  if (!existsSync(bin)) {
    const latest = (await fetch("https://api.github.com/repos/caddyserver/caddy/releases/latest").then((r) => r.json())) as { tag_name?: string }
    const v = latest.tag_name?.replace(/^v/, "")
    if (!v) throw new Error("couldn't find Caddy's latest release")
    const tgz = join(OPT, "caddy.tar.gz")
    await download(`https://github.com/caddyserver/caddy/releases/download/v${v}/caddy_${v}_linux_${goArch(arch)}.tar.gz`, tgz)
    await must(["tar", "-xzf", tgz, "-C", OPT, "caddy"])
    rmSync(tgz)
  }
  mkdirSync(join(HOME, "caddy"), { recursive: true })
  await must(["chown", "-R", "zorel:zorel", join(HOME, "caddy")])
  writeFileSync(CADDY_UNIT, caddyUnitFile(host))
  await must(["systemctl", "daemon-reload"])
  await must(["systemctl", "enable", "--now", "zorel-caddy"])
  await must(["systemctl", "restart", "zorel-caddy"])
}

export async function setupAccess(access: Access, a: { token?: string | undefined; host?: string | undefined; arch: string }) {
  if (access === "cloudflare") await setupCloudflare(a.token!, a.arch)
  if (access === "domain") await setupCaddy(a.host!, a.arch)
}

const RESTARTS: Record<Method, string[]> = {
  direct: ["systemctl", "show", "zorel", "-p", "NRestarts", "--value"],
  docker: ["docker", "inspect", "-f", "{{.RestartCount}}", CONTAINER]
}
/** Waits for Zorel's /api/server: its answer (whether it still needs an owner), or undefined after `seconds`, or once `method`'s service keeps failing. */
export async function waitUp(seconds = 90, method?: Method): Promise<{ needsOwner: boolean } | undefined> {
  const end = Date.now() + seconds * 1000
  while (Date.now() < end) {
    const info = await fetch(`http://127.0.0.1:${PORT}/api/server`, { signal: AbortSignal.timeout(2000) })
      .then((r) => (r.ok ? (r.json() as Promise<{ needsOwner: boolean }>) : undefined))
      .catch(() => undefined)
    if (info) return info
    if (method && Number((await run(RESTARTS[method])).out) >= 3) return undefined
    await Bun.sleep(1000)
  }
  return undefined
}

export const logsCommand = (method: Method) => (method === "docker" ? `docker logs ${CONTAINER}` : "journalctl -u zorel")

/** The last lines the service wrote: why it didn't start. */
export async function lastLogs(method: Method): Promise<string> {
  const r = await run(method === "docker" ? ["docker", "logs", "--tail", "15", CONTAINER] : ["journalctl", "-u", "zorel", "-n", "15", "--no-pager", "-o", "cat"])
  return r.out
}

export function saveInstall(i: Installed) {
  remember(i)
}

/** Removes Zorel; the data too only when asked. */
export async function uninstall(i: Installed, deleteData: boolean) {
  if (i.access === "cloudflare") await run(["cloudflared", "service", "uninstall"])
  if (i.access === "tailscale") await run(["tailscale", "serve", "reset"])
  if (i.method === "docker") {
    await dropContainer(CONTAINER)
    if (deleteData) await run(["docker", "volume", "rm", VOLUME, HOME_VOLUME])
  }
  await dropProfile()
  // One at a time: systemctl refuses the whole command when one unit doesn't exist (no Caddy on most installs).
  for (const unit of ["zorel", "zorel-caddy"]) {
    await run(["systemctl", "disable", "--now", unit])
    await run(["systemctl", "reset-failed", unit]) // stopped on purpose: not a failure to remember
  }
  rmSync(UNIT, { force: true })
  rmSync(CADDY_UNIT, { force: true })
  await run(["systemctl", "daemon-reload"])
  rmSync(OPT, { recursive: true, force: true })
  if (deleteData) {
    rmSync(HOME, { recursive: true, force: true })
    await run(["userdel", "zorel"])
  }
  rmSync(ETC, { recursive: true, force: true })
}
