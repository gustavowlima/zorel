// The setup wizard's pure parts (setup/main.ts runs them): which language to speak, what the machine has, and the
// files a direct install writes. Nothing here touches the system, so it is tested as is.
import type { Language } from "@zorel/i18n"
import { PROBE } from "../engines/bwrap"

export const PORT = 4317
export const OPT = "/opt/zorel" // the program and what ships with it
export const HOME = "/var/lib/zorel" // the `zorel` user's home: the agent CLIs' sign-ins and project folders (~/…)
export const DATA = `${HOME}/data` // Zorel's data, apart from the home: a project folder may never be inside the data
export const BACKUP = "/var/backups/zorel" // the database before an update; only root reads it
export const ETC = "/etc/zorel" // zorel.env and setup.json
export const UNIT = "/etc/systemd/system/zorel.service"
export const CADDY_UNIT = "/etc/systemd/system/zorel-caddy.service"
// The update asked for in Zorel (setup/auto.ts): a system service runs it with a program of its own, outside what Zorel may write.
export const UPDATES = "/var/lib/zorel-update" // what it says of itself (status.json), which Zorel only reads
export const HELPER = "/usr/local/lib/zorel/zorel-server"
export const CLI = "/usr/local/bin/zorel" // the `zorel` command (setup/cli.ts), run by that same program
export const UPDATE_UNIT = "/etc/systemd/system/zorel-update.service"
export const UPDATE_PATH = "/etc/systemd/system/zorel-update.path"
export const REQUEST = "update-request" // in Zorel's data folder: an empty file, the only thing Zorel can say to it
export const CONTAINER = "zorel"
export const VOLUME = "zorel-data"
export const HOME_VOLUME = "zorel-home" // the container's home: the agent CLIs, their sign-ins and project folders (~/…)
export const PROFILE = "zorel-agents"
export const APPARMOR = `/etc/apparmor.d/${PROFILE}`
export const REPO = "gustavowlima/zorel"
export const IMAGE = `ghcr.io/${REPO}:latest`

export type Access = "cloudflare" | "tailscale" | "domain" | "proxy"
export type Method = "direct" | "docker"
/** What an install was made with: setup.json, read again to update it the same way. */
export type Installed = { method: Method; access: Access; url: string; language: Language; image?: string; version?: string; previous?: { at: number; image?: string; version?: string } }
// image: another than the published one (--image). version: what is installed (none: not a release). previous: the version
// set aside by the last update (when, its image and version)

/** The language of `LC_ALL`, `LC_MESSAGES` or `LANG` (POSIX order); undefined when unset, C/POSIX, or one Zorel lacks. */
export function languageOf(env: Record<string, string | undefined>): Language | undefined {
  const raw = [env.LC_ALL, env.LC_MESSAGES, env.LANG].find((v) => v?.trim())
  const tag = raw?.toLowerCase() ?? ""
  if (tag.startsWith("pt")) return "pt-BR"
  if (tag.startsWith("en")) return "en"
  return undefined
}

/** `--lang pt-BR`, `--lang=en`. */
export function languageFlag(args: readonly string[]): Language | undefined {
  const i = args.findIndex((a) => a === "--lang" || a.startsWith("--lang="))
  if (i < 0) return undefined
  const v = (args[i]!.includes("=") ? args[i]!.split("=")[1] : args[i + 1])?.toLowerCase()
  return v?.startsWith("pt") ? "pt-BR" : v?.startsWith("en") ? "en" : undefined
}

/** A `--name value` (or `--name=value`) argument. */
export function flag(args: readonly string[], name: string): string | undefined {
  const i = args.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (i < 0) return undefined
  return args[i]!.includes("=") ? args[i]!.slice(args[i]!.indexOf("=") + 1) : args[i + 1]
}

/** "x64" or "arm64" from `uname -m` / process.arch; undefined for anything else. */
export function archOf(machine: string): "x64" | "arm64" | undefined {
  if (["x86_64", "amd64", "x64"].includes(machine)) return "x64"
  if (["aarch64", "arm64"].includes(machine)) return "arm64"
  return undefined
}

/** A host name as typed ("zorel.example.com", maybe with https:// or a path): the bare host, or undefined. */
export function hostOf(text: string): string | undefined {
  const host = text
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/[/?#].*$/, "")
    .toLowerCase()
  return /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) ? host : undefined
}

/** An https address's origin (no path); undefined when it isn't https. */
export function httpsOrigin(text: string): string | undefined {
  const raw = text.trim()
  if (!URL.canParse(raw)) return undefined
  const u = new URL(raw)
  return u.protocol === "https:" && !u.username && !u.password ? u.origin : undefined
}

/** This machine's HTTPS name on its tailnet, from `tailscale status --json` ("host.tailnet.ts.net."). */
export function tailscaleUrl(statusJson: string): string | undefined {
  try {
    const name = (JSON.parse(statusJson) as { Self?: { DNSName?: string } }).Self?.DNSName?.replace(/\.$/, "")
    return name ? `https://${name}` : undefined
  } catch {
    return undefined
  }
}

/** The sha256 a SHA256SUMS file gives `file` ("<hex>  <file>" per line). */
export function checksumFor(sums: string, file: string): string | undefined {
  for (const line of sums.split("\n")) {
    const [hex, name] = line.trim().split(/\s+\*?/)
    if (name === file && /^[0-9a-f]{64}$/i.test(hex ?? "")) return hex!.toLowerCase()
  }
  return undefined
}

/** Who the server believes about a visitor's address: the proxy in front of it (every access way runs on this host). */
const trustedProxy = (method: Method) => (method === "docker" ? "172.17.0.1" : "127.0.0.1")

/** KEY=value lines (zorel.env) as a map. */
export function envOf(text: string): Record<string, string> {
  return Object.fromEntries(
    text
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#") && l.includes("="))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)])
  )
}

/** The key in what Cloudflare shows: the whole `cloudflared service install eyJ…` line, or the key alone. */
export const tunnelToken = (text: string): string | undefined => /eyJ[\w+/=-]{20,}/.exec(text)?.[0]

/**
 * Lets the agents' sandbox make user namespaces where AppArmor refuses them to every program (Ubuntu 23.10 and later);
 * the system's own restriction stays on. A direct install allows bubblewrap alone. In Docker a profile for a path on the
 * host doesn't reach the container's bubblewrap, so Zorel's container runs in this profile, by its name.
 */
export const apparmorProfile = (method: Method): string => `# Written by Zorel's setup: the agents' sandbox (bubblewrap) needs user namespaces.
abi <abi/4.0>,
include <tunables/global>

profile ${PROFILE}${method === "direct" ? " /usr/bin/bwrap" : ""} flags=(unconfined) {
  userns,
}
`

/** Runs one of the program's own commands on this install, as the service's user, with the terminal. */
export const asService = (method: Method, ...args: string[]): string[] =>
  method === "docker" ? ["docker", "exec", "-it", CONTAINER, "bun", "apps/server/src/entry.ts", ...args] : ["runuser", "-u", "zorel", "--", "env", `HOME=${HOME}`, `${OPT}/zorel-server`, ...args]

// What the service may do, in its unit and in the sandbox's trial run.
const LIMITS = ["NoNewPrivileges=true", "ProtectSystem=full", "PrivateTmp=true"]

/** Tries the agents' sandbox where the agents will run: the service's user and limits, or the container. */
export const sandboxProbe = (method: Method): string[] =>
  method === "docker"
    ? ["docker", "exec", CONTAINER, "bwrap", ...PROBE]
    : ["systemd-run", "--uid=zorel", "--gid=zorel", ...LIMITS.flatMap((l) => ["-p", l]), "--wait", "--pipe", "--quiet", "bwrap", ...PROBE]

/** How to run `pair` on this install, as the person types it: as the `zorel` user (its data, its files), or inside the container. */
export function pairCommand(method: Method): string {
  return method === "docker" ? `docker exec ${CONTAINER} bun apps/server/src/entry.ts pair` : `sudo -u zorel ${OPT}/zorel-server pair`
}

const ENV_HEADER = "# Written by Zorel's setup"

/** /etc/zorel/zorel.env for a direct install. `old`: the file as it was; what a person added to it stays, as written. */
export function envFile(url: string, method: Method, language: Language, old = ""): string {
  const lines: Record<string, string> = {
    ZOREL_SERVER: "1",
    ZOREL_PUBLIC_URL: url,
    ZOREL_HOME: DATA,
    ZOREL_LISTEN: `127.0.0.1:${PORT}`,
    ZOREL_TRUSTED_PROXIES: trustedProxy(method),
    ZOREL_WEB_DIR: `${OPT}/web`,
    ZOREL_MIGRATIONS: `${OPT}/drizzle`,
    ZOREL_PLAYWRIGHT: `${OPT}/playwright-core`,
    ZOREL_ONNX: `${OPT}/onnxruntime-node/dist/index.cjs`,
    ZOREL_UPDATE_DIR: UPDATES,
    LANG: language === "pt-BR" ? "pt_BR.UTF-8" : "en_US.UTF-8",
    NODE_ENV: "production"
  }
  const added = (old ? old.replace(/\n$/, "").split("\n") : []).filter((l) => !l.startsWith(ENV_HEADER) && !Object.hasOwn(lines, l.split("=")[0]!.trim()))
  return [`${ENV_HEADER} (curl -fsSL https://zorel.dev/server | sh). Run it again to change this.`, ...Object.entries(lines).map(([k, v]) => `${k}=${v}`), ...added, ""].join("\n")
}

/** The systemd unit of a direct install: the `zorel` user, its home the data folder, restarted when it stops. */
export function unitFile(): string {
  return `[Unit]
Description=Zorel (team server)
After=network-online.target
Wants=network-online.target

[Service]
User=zorel
Group=zorel
WorkingDirectory=${HOME}
Environment=HOME=${HOME}
EnvironmentFile=${ETC}/zorel.env
ExecStart=${OPT}/zorel-server
Restart=on-failure
RestartSec=3
${LIMITS.join("\n")}

[Install]
WantedBy=multi-user.target
`
}

/**
 * What updates Zorel when an admin asks in the app: the .path unit sees the request in the data folder and starts the
 * service, as root. It also runs at each boot, to undo an update a power loss cut. A stop waits for the old version to be back.
 */
export const updateUnitFile = (method: Method): string => `[Unit]
Description=Zorel's update
Wants=network-online.target
After=network-online.target${method === "docker" ? " docker.service" : ""}

[Service]
Type=oneshot
ExecStart=${HELPER} server-update
Environment=DEBIAN_FRONTEND=noninteractive
TimeoutStartSec=1h
TimeoutStopSec=5min

[Install]
WantedBy=multi-user.target
`
/** The `zorel` command: a line that runs the program above, so it is as new as the last update. */
export const cliFile = (): string => `#!/bin/sh
# Written by Zorel's setup.
exec ${HELPER} cli "$@"
`
export const updatePathFile = (data: string): string => `[Unit]
Description=Zorel's update, when asked for in the app

[Path]
PathExists=${data}/${REQUEST}

[Install]
WantedBy=multi-user.target
`

/** Caddy in front of Zorel for a domain: the certificate is its own, every request goes to the loopback port. */
export function caddyUnitFile(host: string): string {
  return `[Unit]
Description=Zorel's HTTPS (Caddy)
After=network-online.target
Wants=network-online.target

[Service]
User=zorel
Group=zorel
ExecStart=${OPT}/caddy reverse-proxy --from ${host} --to 127.0.0.1:${PORT}
Environment=XDG_DATA_HOME=${HOME}/caddy XDG_CONFIG_HOME=${HOME}/caddy
Restart=on-failure
AmbientCapabilities=CAP_NET_BIND_SERVICE

[Install]
WantedBy=multi-user.target
`
}

// The agents' sandbox (bubblewrap) makes namespaces of its own inside the container, which Docker's default profiles
// refuse. Without these Zorel runs, with every agent that needs the sandbox held back and the vault closed.
const sandboxOpts = (apparmor: string) => ["seccomp=unconfined", `apparmor=${apparmor}`, "systempaths=unconfined"].flatMap((o) => ["--security-opt", o])

/** `docker run` for the Docker way: loopback only, the data and the home in their volumes, restarted with the machine. `apparmor`: PROFILE where the machine needs it. */
export function dockerRunArgs(url: string, image: string, language: Language, apparmor = "unconfined"): string[] {
  return [
    "run",
    "-d",
    "--name",
    CONTAINER,
    "--restart",
    "unless-stopped",
    "--init", // reaps what agents, the browser and git leave behind: Zorel is process 1 and doesn't
    ...sandboxOpts(apparmor),
    "-p",
    `127.0.0.1:${PORT}:${PORT}`,
    "-v",
    `${VOLUME}:/data`,
    "-v",
    `${HOME_VOLUME}:/home/bun`,
    "-v",
    `${UPDATES}:/update:ro`,
    "-e",
    "ZOREL_UPDATE_DIR=/update",
    "-e",
    `ZOREL_PUBLIC_URL=${url}`,
    "-e",
    `ZOREL_TRUSTED_PROXIES=${trustedProxy("docker")}`,
    "-e",
    `LANG=${language === "pt-BR" ? "pt_BR.UTF-8" : "en_US.UTF-8"}`,
    image
  ]
}
