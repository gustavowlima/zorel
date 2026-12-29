// What the setup wizard does to the machine (setup/main.ts asks, this acts): commands, downloads, files, services. One
// service, `Machine`, over Effect's own processes, files and HTTP, so the steps that matter can be tried against a
// pretend machine (update.test.ts). Every step finishes or fails with what went wrong, in words for the person.
import { BunServices } from "@effect/platform-bun"
import type { ServerUpdate } from "@zorel/contracts"
import { Context, Data, Effect, FileSystem, Layer, Schedule, Schema, Stream } from "effect"
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { existsSync, readFileSync, readlinkSync } from "node:fs"
import { unlink, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { versionOf } from "../cli/versions"
import { runToEnd } from "#server/lib/command"
import { installCommand, missingPrograms } from "../meetings/sign-in-programs"
import {
  type Access, APPARMOR, apparmorProfile, BACKUP, CADDY_UNIT, caddyUnitFile, checksumFor, CLI, cliFile, CONTAINER, DATA, dockerRunArgs, envFile, envOf, ETC, HELPER, HOME, HOME_VOLUME, IMAGE,
  type Installed, languageOf, type Method, OPT, PORT, PROFILE, REPO, REQUEST, sandboxProbe, tailscaleUrl, UNIT, unitFile, UPDATE_PATH, UPDATE_UNIT, updatePathFile, UPDATES, updateUnitFile, VOLUME
} from "./plan"
import { releaseOf } from "./release"

/** A step that didn't happen, and why, as the machine said it. */
export class SetupFailed extends Data.TaggedError("SetupFailed")<{ readonly reason: string }> {
  override get message() {
    return this.reason
  }
}
/** A download that isn't what the release published. */
export class BadChecksum extends Data.TaggedError("BadChecksum")<{}> {}

export interface Ran {
  readonly ok: boolean
  readonly out: string
}
interface RunOptions {
  /** The command has the person's terminal: a link to open, a code to type. */
  readonly show?: boolean
  readonly env?: Record<string, string>
}

export const hasSystemd = () => existsSync("/run/systemd/system")
export const isRoot = () => process.getuid?.() === 0
export const logsCommand = (method: Method) => (method === "docker" ? `docker logs ${CONTAINER}` : "journalctl -u zorel")

/** The settings the service runs with (a direct install's file, or the container's own) and the language to speak. */
export function serviceEnv(): { env: Record<string, string | undefined>; language: Installed["language"] } {
  const file = join(ETC, "zorel.env")
  const saved = existsSync(file) ? envOf(readFileSync(file, "utf8")) : {}
  return { env: { ...saved, ...process.env }, language: languageOf(process.env) ?? languageOf(saved) ?? "en" }
}

const SAVED = join(ETC, "setup.json")
const ENV = join(ETC, "zorel.env")
const FRESH = `${OPT}.new`
const releaseFile = (name: string) => `${process.env.ZOREL_RELEASES ?? `https://github.com/${REPO}/releases/latest/download`}/${name}` // another only in the tests of the update
const WORK = join(UPDATES, "work") // a version on its way in; never /tmp, which may be memory
const STATUS = join(UPDATES, "status.json")
const BUSY = "/run/zorel-setup.pid"
/** The key this program accepts updates from; written into a release's program, none in one run from the code. */
export const updateKey = () => process.env.ZOREL_UPDATE_PUBKEY
/** The version of the program running this (undefined: not a release). */
export const ownVersion = () => versionOf(process.env.ZOREL_VERSION ?? "")
const goArch = (arch: string) => (arch === "arm64" ? "arm64" : "amd64")
const RESTARTS: Record<Method, string[]> = {
  direct: ["systemctl", "show", "zorel", "-p", "NRestarts", "--value"],
  docker: ["docker", "inspect", "-f", "{{.RestartCount}}", CONTAINER]
}
const LOGS: Record<Method, string[]> = {
  direct: ["journalctl", "-u", "zorel", "-n", "15", "--no-pager", "-o", "cat"],
  docker: ["docker", "logs", "--tail", "15", CONTAINER]
}
const ServerInfo = Schema.Struct({ needsOwner: Schema.Boolean })
class NotUpYet extends Data.TaggedError("NotUpYet")<{}> {}

// A process of this program, and not another that took the number of one long gone.
function isSetup(pid: number): boolean {
  try {
    return readlinkSync(`/proc/${pid}/exe`).includes("zorel-server")
  } catch {
    return false
  }
}

/** Exported for its test, over a pretend file system and processes. */
export const makeMachine = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const http = HttpClient.filterStatusOk(yield* HttpClient.HttpClient)
  // A download over a poor connection is asked for again; the answer of this machine's own server is not.
  const web = http.pipe(HttpClient.retryTransient({ times: 3, schedule: Schedule.exponential("1 second") }))

  // What a file or a request said, as this step's failure.
  const step = <A, R>(work: Effect.Effect<A, { readonly message: string }, R>) => Effect.mapError(work, (e) => new SetupFailed({ reason: e.message }))
  const fs = {
    exists: (p: string) => step(files.exists(p)),
    mkdir: (p: string) => step(files.makeDirectory(p, { recursive: true })),
    remove: (p: string) => step(files.remove(p, { recursive: true, force: true })),
    write: (p: string, text: string) => step(files.writeFileString(p, text)),
    rename: (a: string, b: string) => step(files.rename(a, b)),
    copy: (a: string, b: string) => step(files.copyFile(a, b)),
    chmod: (p: string, mode: number) => step(files.chmod(p, mode))
  }

  /** Runs a command to its end. One that isn't there, or can't start, is one that failed. */
  const run = (cmd: ReadonlyArray<string>, o: RunOptions = {}): Effect.Effect<Ran> => {
    const [program = "", ...args] = cmd
    const env = { ...process.env, ...o.env }
    // In the person's terminal it stays in the wizard's process group: in one of its own it couldn't read the keys.
    if (o.show) return Effect.match(spawner.exitCode(ChildProcess.make(program, args, { stdin: "inherit", stdout: "inherit", stderr: "inherit", detached: false, env })), { onFailure: (e) => ({ ok: false, out: e.message }), onSuccess: (code) => ({ ok: code === 0, out: "" }) })
    return runToEnd(ChildProcess.make(program, args, { stdin: "ignore", env })).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.match({ onFailure: (e) => ({ ok: false, out: e.message }), onSuccess: (r) => ({ ok: r.code === 0, out: (r.out + r.err).trim() }) })
    )
  }
  const must = (cmd: ReadonlyArray<string>, o?: RunOptions) =>
    Effect.flatMap(run(cmd, o), (r) => (r.ok ? Effect.succeed(r.out) : Effect.fail(new SetupFailed({ reason: `${cmd.join(" ")}: ${r.out.split("\n").slice(-3).join(" ") || "failed"}` }))))

  const hasDocker = Effect.suspend(() => (Bun.which("docker") ? Effect.map(run(["docker", "info"]), (r) => r.ok) : Effect.succeed(false)))

  /** Docker, by its own official installer (which also turns it on). */
  const installDocker = Effect.gen(function* () {
    yield* must(["sh", "-c", "curl -fsSL https://get.docker.com | sh"])
    if (!(yield* hasDocker)) return yield* new SetupFailed({ reason: "docker info" })
  })

  const installed = Effect.map(Effect.option(files.readFileString(SAVED)), (text) => {
    try {
      return text._tag === "Some" ? (JSON.parse(text.value) as Installed) : undefined
    } catch {
      return undefined // half written: as if it weren't there
    }
  })
  const saveInstall = (i: Installed) => Effect.andThen(fs.mkdir(ETC), fs.write(SAVED, `${JSON.stringify(i, null, 2)}\n`))

  // ---------- downloads ----------

  /** Downloads `url` to `to`; checked against `sha256` when given (a release's SHA256SUMS). */
  const download = Effect.fnUntraced(function* (url: string, to: string, sha256?: string) {
    yield* step(web.get(url).pipe(Effect.flatMap((res) => Stream.run(res.stream, files.sink(to))), Effect.timeout("15 minutes")))
    if (!sha256) return
    const hash = new Bun.CryptoHasher("sha256")
    yield* step(Stream.runForEach(files.stream(to), (part) => Effect.sync(() => void hash.update(part))))
    if (hash.digest("hex") !== sha256) return yield* new BadChecksum()
  })

  // Where this program runs from, when that is an unpacked server bundle (the bootstrap's download): installed as is.
  const ownBundle = () => {
    const dir = dirname(process.execPath)
    return dir !== OPT && existsSync(join(dir, "drizzle")) && existsSync(join(dir, "playwright-core")) ? dir : undefined
  }

  /**
   * The server bundle to install: `--bundle` (a folder, a .tar.gz or its URL), else the one this program came in,
   * else the latest release's, checked against its SHA256SUMS. Unpacked beside the program in use, which keeps running.
   */
  const fetchProgram = Effect.fn("setup.fetchProgram")(function* (arch: string, from: string | undefined) {
    const work = yield* step(files.makeTempDirectoryScoped({ prefix: "zorel-setup-" }))
    const to = join(work, "zorel-server.tar.gz")
    const bundle = yield* Effect.gen(function* () {
      if (from && existsSync(from)) return from
      if (from) return yield* Effect.as(download(from, to), to)
      const own = ownBundle()
      if (own) return own
      const name = `zorel-server-linux-${arch}.tar.gz`
      const sums = yield* step(Effect.flatMap(web.get(releaseFile("SHA256SUMS")), (res) => res.text))
      const sha = checksumFor(sums, name)
      if (!sha) return yield* new BadChecksum()
      return yield* Effect.as(download(releaseFile(name), to, sha), to)
    })
    yield* fs.remove(FRESH)
    yield* fs.mkdir(FRESH)
    const folder = (yield* step(files.stat(bundle))).type === "Directory"
    yield* must(folder ? ["cp", "-a", `${bundle}/.`, FRESH] : ["tar", "-xzf", bundle, "-C", FRESH, "--strip-components=1"])
    if (!(yield* fs.exists(join(FRESH, "zorel-server")))) return yield* new SetupFailed({ reason: "the bundle has no zorel-server" })
    yield* must(["chown", "-R", "root:root", FRESH]) // never whoever built the bundle: that number may be a person here
  }, Effect.scoped)

  /** Puts the unpacked program in /opt/zorel with one rename, with the Caddy (installed apart) found in `from`. */
  const placeProgram = Effect.fnUntraced(function* (from: string = OPT) {
    if (yield* fs.exists(join(from, "caddy"))) {
      yield* fs.copy(join(from, "caddy"), join(FRESH, "caddy"))
      yield* fs.chmod(join(FRESH, "caddy"), 0o755)
    }
    yield* fs.remove(OPT)
    yield* fs.rename(FRESH, OPT)
  })

  // ---------- a direct install ----------

  /** The `zorel` system user, whose home is the data folder. */
  const ensureUser = Effect.gen(function* () {
    if (!(yield* run(["id", "zorel"])).ok) yield* must(["useradd", "--system", "--home-dir", HOME, "--create-home", "--shell", "/usr/sbin/nologin", "zorel"])
    yield* fs.mkdir(DATA)
    yield* must(["chown", "-R", "zorel:zorel", HOME])
    yield* must(["chmod", "700", HOME])
  })

  /** The system libraries the agents' headless Chromium needs (Playwright knows them per distribution). */
  const browserDeps = run([join(OPT, "zorel-server"), join(OPT, "playwright-core", "cli.js"), "install-deps", "chromium-headless-shell"], { env: { BUN_BE_BUN: "1" } })

  /** The agents' sandbox (bubblewrap, socat). Best effort: without it the server runs and says what is held back. */
  const sandboxDeps = Effect.suspend(() => {
    const manager = ["apt-get", "dnf", "zypper"].find((m) => Bun.which(m))
    return manager ? run([manager, "install", "-y", "bubblewrap", "socat"]) : Effect.succeed({ ok: false, out: "bubblewrap, socat" })
  })

  /** What the Meet sign-in needs (sign-in-programs.ts), apart from the sandbox: one missing package doesn't hold the other. */
  const meetingDeps = Effect.suspend(() => {
    const missing = missingPrograms()
    if (!missing.length) return Effect.succeed({ ok: true, out: "" })
    const install = installCommand(missing)
    return install ? run(install) : Effect.succeed({ ok: false, out: missing.join(", ") })
  })

  /** `pair` and `signin` run as zorel and read the settings; only root changes them. */
  const ownEnv = Effect.andThen(fs.chmod(ENV, 0o640), must(["chown", "root:zorel", ENV]))

  /** The env file, the unit, and the service on. */
  const startDirect = Effect.fnUntraced(function* (url: string, language: Installed["language"]) {
    yield* fs.mkdir(ETC)
    const old = (yield* fs.exists(ENV)) ? yield* step(files.readFileString(ENV)) : ""
    yield* fs.write(ENV, envFile(url, "direct", language, old))
    yield* ownEnv
    yield* fs.write(UNIT, unitFile())
    yield* must(["systemctl", "daemon-reload"])
    yield* must(["systemctl", "enable", "zorel"])
    yield* must(["systemctl", "restart", "zorel"])
  })

  // ---------- Docker ----------

  /** Removes a container and, when it came from the registry, its image: gigabytes a version. One built here stays. */
  const dropContainer = Effect.fnUntraced(function* (name: string) {
    const image = yield* run(["docker", "inspect", "-f", "{{.Image}}", name])
    yield* run(["docker", "rm", "-f", name])
    if (!image.ok) return
    const from = yield* run(["docker", "image", "inspect", "-f", "{{.RepoDigests}}", image.out])
    if (from.out.includes(IMAGE.split(":")[0]!)) yield* run(["docker", "rmi", image.out]) // refused while another container uses it
  })

  /** The image on this machine. One given by hand (--image) may have been built here: used as it is. */
  const pullImage = Effect.fnUntraced(function* (image: string = IMAGE) {
    if (image === IMAGE || !(yield* run(["docker", "image", "inspect", image])).ok) yield* must(["docker", "pull", image])
  })

  /** The ZOREL_* settings a person gave this container: not the ones its image brings. */
  const addedSettings = Effect.fnUntraced(function* (name: string) {
    const envOfIt = (...args: string[]) => Effect.map(must(["docker", ...args]), (out) => (JSON.parse(out) ?? []) as string[])
    const image = yield* must(["docker", "inspect", "-f", "{{.Image}}", name])
    const own = new Set(yield* envOfIt("image", "inspect", "-f", "{{json .Config.Env}}", image))
    const all = yield* envOfIt("inspect", "-f", "{{json .Config.Env}}", name)
    return all.filter((e) => e.startsWith("ZOREL_") && !own.has(e)).map((e) => [e.slice(0, e.indexOf("=")), e.slice(e.indexOf("=") + 1)] as const)
  })

  /** `old`: the container this one replaces, whose added settings it keeps. */
  const runContainer = Effect.fnUntraced(function* (url: string, image: string = IMAGE, language: Installed["language"], old?: string) {
    const profile = (yield* loadProfile("docker")) ? PROFILE : undefined // before the container: it starts inside it
    const args = dockerRunArgs(url, image, language, profile)
    const added = (old ? yield* addedSettings(old) : []).filter(([k]) => !args.some((a) => a.startsWith(`${k}=`)))
    args.splice(-1, 0, ...added.flatMap(([k]) => ["-e", k]))
    yield* run(["docker", "rm", "-f", CONTAINER])
    // By name only, the values in docker's environment: a command that fails is told whole, and they may be secrets.
    yield* must(["docker", ...args], { env: Object.fromEntries(added) })
  })

  // ---------- the agents' sandbox ----------

  /** Loads Zorel's AppArmor profile where the system refuses user namespaces; false where that isn't needed, or fails. */
  const loadProfile = Effect.fnUntraced(function* (method: Method) {
    const restricted = yield* Effect.orElseSucceed(files.readFileString("/proc/sys/kernel/apparmor_restrict_unprivileged_userns"), () => "")
    if (restricted.trim() !== "1" || !Bun.which("apparmor_parser")) return false
    yield* fs.write(APPARMOR, apparmorProfile(method))
    const loaded = yield* run(["apparmor_parser", "-r", APPARMOR])
    if (!loaded.ok) yield* fs.remove(APPARMOR)
    return loaded.ok
  })
  const dropProfile = Effect.gen(function* () {
    if (!(yield* fs.exists(APPARMOR))) return
    yield* run(["apparmor_parser", "-R", APPARMOR])
    yield* fs.remove(APPARMOR)
  })

  /** Whether the agents' sandbox starts here. In a direct install AppArmor may be what stops it: allowed, and tried again. */
  const trySandbox = Effect.fn("setup.trySandbox")(function* (method: Method) {
    const tried = yield* run(sandboxProbe(method))
    if (tried.ok || method === "docker" || !(yield* loadProfile(method))) return tried
    const again = yield* run(sandboxProbe(method))
    if (!again.ok) yield* dropProfile // it changed nothing: not left behind
    return again
  })

  // ---------- the update asked for in the app (setup/auto.ts) ----------

  const dataDir = (method: Method) => (method === "direct" ? Effect.succeed(DATA) : must(["docker", "volume", "inspect", "-f", "{{.Mountpoint}}", VOLUME]))

  /** Only one program at a time changes this install: the wizard in a terminal, or the update service. */
  const alone = Effect.gen(function* () {
    const other = Number(yield* Effect.orElseSucceed(files.readFileString(BUSY), () => ""))
    if (other && other !== process.pid && isSetup(other)) return yield* new SetupFailed({ reason: `another Zorel setup or update is running (process ${other})` })
    yield* fs.write(BUSY, String(process.pid))
  })

  // A `zorel` someone else put there is never replaced or removed.
  const ownCli = Effect.map(Effect.option(files.readFileString(CLI)), (text) => text._tag === "Some" && text.value.includes(HELPER))

  /** Leaves (or refreshes) on the machine what updates Zorel when asked in the app; false where that can't be: no systemd, an image of one's own, a program that isn't a release. */
  const enableUpdates = Effect.fn("setup.enableUpdates")(function* (i: Installed) {
    if (!hasSystemd() || i.image || !updateKey()) return yield* Effect.as(disableUpdates, false)
    // Its own copy of this program: root never runs a file from a folder an update is replacing.
    yield* fs.mkdir(dirname(HELPER))
    yield* fs.copy(process.execPath, `${HELPER}.new`)
    yield* fs.chmod(`${HELPER}.new`, 0o755)
    yield* fs.rename(`${HELPER}.new`, HELPER)
    yield* fs.write(UPDATE_UNIT, updateUnitFile(i.method))
    yield* fs.write(UPDATE_PATH, updatePathFile(yield* dataDir(i.method)))
    yield* fs.mkdir(UPDATES)
    yield* fs.chmod(UPDATES, 0o755)
    if (!(yield* fs.exists(STATUS))) yield* tell({ state: "idle", version: null, reason: null })
    if (!(yield* fs.exists(CLI)) || (yield* ownCli)) {
      yield* fs.write(CLI, cliFile())
      yield* fs.chmod(CLI, 0o755)
    }
    yield* must(["systemctl", "daemon-reload"])
    yield* must(["systemctl", "enable", "zorel-update.service"])
    yield* must(["systemctl", "enable", "--now", "zorel-update.path"])
    return true
  })
  const disableUpdates = Effect.gen(function* () {
    yield* run(["systemctl", "disable", "--now", "zorel-update.path"])
    yield* run(["systemctl", "disable", "zorel-update.service"])
    if (yield* ownCli) yield* fs.remove(CLI)
    for (const p of [UPDATE_PATH, UPDATE_UNIT, dirname(HELPER), UPDATES]) yield* fs.remove(p)
  })

  /** What Zorel shows of the update (it reads this folder and can't write to it). Whole or not there. */
  const tell = Effect.fnUntraced(function* (s: Omit<ServerUpdate, "at">) {
    yield* fs.write(`${STATUS}.new`, JSON.stringify({ ...s, reason: s.reason?.slice(-2000) ?? null, at: Date.now() }))
    yield* fs.rename(`${STATUS}.new`, STATUS)
  })
  const told = Effect.map(Effect.option(files.readFileString(STATUS)), (text) => (text._tag === "Some" ? (JSON.parse(text.value) as ServerUpdate) : undefined))

  /** Whether Zorel asked. The request is taken by its name alone, never read: whatever is there says only "update". */
  const takeRequest = Effect.fnUntraced(function* (method: Method) {
    const asked = join(yield* dataDir(method), REQUEST)
    if (!(yield* fs.exists(asked))) return false
    yield* tell({ state: "downloading", version: null, reason: null }) // before it goes: whoever follows the update never finds neither
    return yield* Effect.promise(() => unlink(asked).then(() => true, () => false))
  })

  /** Asks as Zorel does, from the terminal. The folder is the server's own: `wx` never follows a link left there. */
  const askUpdate = Effect.fnUntraced(function* (method: Method) {
    const request = join(yield* dataDir(method), REQUEST)
    yield* Effect.tryPromise({ try: () => writeFile(request, "", { flag: "wx" }), catch: (e) => e as NodeJS.ErrnoException }).pipe(
      Effect.catch((e) => (e.code === "EEXIST" ? Effect.void : Effect.fail(new SetupFailed({ reason: e.message })))) // asked already
    )
  })

  /** The latest release, as signed. */
  const latestRelease = Effect.gen(function* () {
    const read = (name: string) => step(web.get(releaseFile(name)).pipe(Effect.flatMap((res) => res.text), Effect.timeout("1 minute")))
    const [text, sig] = yield* Effect.all([read("server.json"), read("server.json.sig")])
    return releaseOf(updateKey() ?? "", text, sig) ?? (yield* new SetupFailed({ reason: "the release isn't signed by Zorel" }))
  })

  /** A release's bundle, checked and unpacked in a folder only root writes to: its path. */
  const fetchBundle = Effect.fn("setup.fetchBundle")(function* (arch: string, sha256: string) {
    const name = `zorel-server-linux-${arch}.tar.gz`
    yield* fs.remove(WORK)
    yield* fs.mkdir(WORK)
    yield* fs.chmod(WORK, 0o700)
    yield* download(releaseFile(name), join(WORK, name), sha256)
    yield* must(["tar", "-xzf", join(WORK, name), "-C", WORK, "--no-same-owner"])
    yield* fs.remove(join(WORK, name))
    return join(WORK, "zorel-server")
  })
  const dropBundle = fs.remove(WORK)

  /** The image a release names, by its digest, kept here under the name the container is made from. */
  const pullExact = (image: string) => Effect.andThen(must(["docker", "pull", image]), must(["docker", "tag", image, IMAGE]))

  // ---------- how the team reaches it ----------
  // The access ways run on this host and point at 127.0.0.1:PORT, whichever way Zorel itself was installed.
  // ponytail: cloudflared and Caddy come from their official GitHub releases over HTTPS, without a second checksum;
  // pin and check them if a release ever ships them inside Zorel's own bundle.

  const setupCloudflare = Effect.fnUntraced(function* (token: string, arch: string) {
    if (!Bun.which("cloudflared")) {
      const to = "/usr/local/bin/cloudflared"
      yield* download(`https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${goArch(arch)}`, to)
      yield* fs.chmod(to, 0o755)
    }
    yield* run(["cloudflared", "service", "uninstall"]) // a token changed since: the service is made again
    yield* must(["cloudflared", "service", "install", token])
  })

  /** Tailscale's own installer when missing, then this machine on the tailnet (the person opens the link it prints). */
  const setupTailscale = Effect.gen(function* () {
    if (!Bun.which("tailscale")) yield* must(["sh", "-c", "curl -fsSL https://tailscale.com/install.sh | sh"])
    const status = yield* run(["tailscale", "status", "--json"])
    if (!status.ok || !status.out.includes('"BackendState": "Running"')) yield* must(["tailscale", "up"], { show: true })
    yield* must(["tailscale", "serve", "--bg", String(PORT)], { show: true }) // the first time it may show a link that turns HTTPS on
    const url = tailscaleUrl(yield* must(["tailscale", "status", "--json"]))
    return url ?? (yield* new SetupFailed({ reason: "tailscale status has no name for this machine" }))
  })

  const setupCaddy = Effect.fnUntraced(function* (host: string, arch: string) {
    yield* fs.mkdir(OPT)
    yield* ensureUser // Caddy runs as zorel too (with the right to bind 80/443), in a Docker install as well
    if (!(yield* fs.exists(join(OPT, "caddy")))) {
      const Release = Schema.Struct({ tag_name: Schema.String })
      const latest = yield* step(Effect.flatMap(web.get("https://api.github.com/repos/caddyserver/caddy/releases/latest"), HttpClientResponse.schemaBodyJson(Release)))
      const v = latest.tag_name.replace(/^v/, "")
      const tgz = join(OPT, "caddy.tar.gz")
      yield* download(`https://github.com/caddyserver/caddy/releases/download/v${v}/caddy_${v}_linux_${goArch(arch)}.tar.gz`, tgz)
      yield* must(["tar", "-xzf", tgz, "-C", OPT, "caddy"])
      yield* fs.remove(tgz)
    }
    yield* fs.mkdir(join(HOME, "caddy"))
    yield* must(["chown", "-R", "zorel:zorel", join(HOME, "caddy")])
    yield* fs.write(CADDY_UNIT, caddyUnitFile(host))
    yield* must(["systemctl", "daemon-reload"])
    yield* must(["systemctl", "enable", "--now", "zorel-caddy"])
    yield* must(["systemctl", "restart", "zorel-caddy"])
  })

  const setupAccess = (access: Access, a: { readonly token?: string | undefined; readonly host?: string | undefined; readonly arch: string }) =>
    access === "cloudflare" ? setupCloudflare(a.token!, a.arch) : access === "domain" ? setupCaddy(a.host!, a.arch) : Effect.void

  // ---------- the server, running ----------

  /**
   * Waits for Zorel's /api/server: its answer (whether it still needs an owner). Undefined after `seconds`, or as soon
   * as `method`'s service has restarted three times: it won't start.
   */
  const waitUp = (seconds = 90, method?: Method) => {
    const asked = http.get(`http://127.0.0.1:${PORT}/api/server`).pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(ServerInfo)), Effect.timeout("2 seconds"), Effect.mapError(() => new NotUpYet()))
    const failing = method ? Effect.map(run(RESTARTS[method]), (r) => Number(r.out) >= 3) : Effect.succeed(false)
    return asked.pipe(
      Effect.catchTag("NotUpYet", (e) => Effect.flatMap(failing, (stop) => (stop ? Effect.succeed(undefined) : Effect.fail(e)))),
      Effect.retry(Schedule.spaced("1 second")),
      Effect.timeoutOption(`${seconds} seconds`),
      Effect.map((o) => (o._tag === "Some" ? o.value : undefined)),
      Effect.orElseSucceed(() => undefined)
    )
  }

  /** The last lines the service wrote: why it didn't start. */
  const lastLogs = (method: Method) => Effect.map(run(LOGS[method]), (r) => r.out)

  /** Removes Zorel; the data too only when asked. */
  const uninstall = Effect.fn("setup.uninstall")(function* (i: Installed, deleteData: boolean) {
    if (i.access === "cloudflare") yield* run(["cloudflared", "service", "uninstall"])
    if (i.access === "tailscale") yield* run(["tailscale", "serve", "reset"])
    if (i.method === "docker") {
      yield* dropContainer(CONTAINER)
      if (deleteData) yield* run(["docker", "volume", "rm", VOLUME, HOME_VOLUME])
    }
    yield* disableUpdates
    yield* dropProfile
    // One at a time: systemctl refuses the whole command when one unit doesn't exist (no Caddy on most installs).
    for (const unit of ["zorel", "zorel-caddy"]) {
      yield* run(["systemctl", "disable", "--now", unit])
      yield* run(["systemctl", "reset-failed", unit]) // stopped on purpose: not a failure to remember
    }
    yield* fs.remove(UNIT)
    yield* fs.remove(CADDY_UNIT)
    yield* run(["systemctl", "daemon-reload"])
    yield* fs.remove(OPT)
    if (deleteData) {
      yield* fs.remove(HOME)
      yield* run(["userdel", "zorel"])
    }
    yield* fs.remove(ETC)
  })

  return {
    backup: BACKUP, run, must, hasDocker, installDocker, installed, saveInstall, fetchProgram, placeProgram, ensureUser, browserDeps, sandboxDeps, meetingDeps, ownEnv, startDirect,
    dropContainer, pullImage, runContainer, trySandbox, setupTailscale, setupAccess, waitUp, lastLogs, uninstall,
    alone, enableUpdates, tell, told, askUpdate, takeRequest, latestRelease, fetchBundle, dropBundle, pullExact
  } as const
})

/** This machine, as the wizard changes it. */
export class Machine extends Context.Service<Machine, Effect.Success<typeof makeMachine>>()("Machine") {
  static layer = Layer.effect(Machine, makeMachine).pipe(Layer.provide(FetchHttpClient.layer), Layer.provideMerge(BunServices.layer))
}
