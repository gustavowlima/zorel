// Server mode (spec 014): Zorel on a person's own server, used by a team. Switched on by the environment of whoever
// runs it; the desktop and local modes never read these. The public URL is where people reach it (a reverse proxy
// with HTTPS, or a private network name): passkeys, origins and OAuth returns all come from it, never from a request.
import { homedir } from "node:os"
import { existsSync, realpathSync, statSync } from "node:fs"
import { delimiter, isAbsolute, join, resolve, sep } from "node:path"

// A browser's session (spec 037 D6): idle 12 h (a use pushes it), 7 days at most from sign-in.
export const WEB_IDLE_MS = 12 * 60 * 60 * 1000
export const WEB_ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000

export interface ServerMode {
  readonly host: string // where the server listens
  readonly port: number
  readonly publicUrl: URL // how people reach it
  readonly mcpUrl?: URL // a public name for /mcp alone, when people reach Zorel over a private network; ZOREL_MCP_URL
  readonly trustedProxies: ReadonlyArray<string> // whose X-Forwarded-For is believed
  readonly folderRoots: ReadonlyArray<string> // where a project's folder is picked from (folders.ts); the home folder by default
  // Web access (spec 037). Both absent = no web app and no browser sign-in, as before.
  readonly webDir?: string // the React app's static build (real path); ZOREL_WEB_DIR
  readonly allowedOrigins?: ReadonlyArray<string> // other origins a browser may call or open sockets from, besides the public URL; ZOREL_ALLOWED_ORIGINS
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"])

// A Host header as a bare name: no port, lower case, without the trailing dot that still reaches the same place.
const nameOf = (host: string) => URL.parse(`http://${host}`)?.hostname.replace(/\.$/, "") ?? ""

/**
 * With a public name for /mcp, the rest of the server answers only at the names people use: the public URL's, an allowed
 * origin's and this machine's. Naming what is refused instead would let any other spelling of that name in.
 */
export function answersAll(mode: ServerMode, host: string | undefined): boolean {
  if (!mode.mcpUrl) return true
  const name = nameOf(host ?? "")
  if (name === nameOf(mode.mcpUrl.host)) return false
  return LOOPBACK.has(name) || [mode.publicUrl.origin, ...(mode.allowedOrigins ?? [])].some((o) => nameOf(new URL(o).host) === name)
}

// From the environment, or undefined when server mode is off. Throws a plain message when it's on but misconfigured
// (the server then refuses to start rather than run open).
export function serverModeFrom(env: Readonly<Record<string, string | undefined>>): ServerMode | undefined {
  if (env.ZOREL_SERVER !== "1") return undefined
  const raw = env.ZOREL_PUBLIC_URL?.trim()
  if (!raw) throw new Error("ZOREL_PUBLIC_URL is required in server mode: the address people use to reach Zorel (https://…).")
  let publicUrl: URL
  try {
    publicUrl = new URL(raw)
  } catch {
    throw new Error(`ZOREL_PUBLIC_URL isn't a URL: ${raw}`)
  }
  // Sign-in over plain HTTP from another machine would hand sessions to the network: only HTTPS, or this machine.
  if (publicUrl.protocol !== "https:" && !(publicUrl.protocol === "http:" && LOOPBACK.has(publicUrl.hostname)))
    throw new Error("ZOREL_PUBLIC_URL must be https:// (a reverse proxy with a certificate, or tailscale serve); plain http only for localhost.")
  const [host, portText] = splitListen(env.ZOREL_LISTEN?.trim() || `127.0.0.1:${env.PORT ?? 4317}`)
  const port = Number(portText)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`ZOREL_LISTEN has no valid port: ${env.ZOREL_LISTEN}`)
  const mcpUrl = mcpUrlFrom(env.ZOREL_MCP_URL, publicUrl)
  const trustedProxies = (env.ZOREL_TRUSTED_PROXIES ?? "").split(",").map((s) => s.trim()).filter(Boolean)
  const webDir = webDirFrom(env.ZOREL_WEB_DIR)
  const allowedOrigins = allowedOriginsFrom(env.ZOREL_ALLOWED_ORIGINS, publicUrl.origin)
  return {
    host,
    port,
    publicUrl: new URL(publicUrl.origin),
    ...(mcpUrl && { mcpUrl }),
    trustedProxies,
    folderRoots: folderRootsFrom(env.ZOREL_FOLDER_ROOTS),
    ...(webDir && { webDir }),
    ...(allowedOrigins.length && { allowedOrigins })
  }
}

// ZOREL_MCP_URL: a name of its own, because everything else is refused there (server-routes.ts).
function mcpUrlFrom(value: string | undefined, publicUrl: URL): URL | undefined {
  const raw = value?.trim()
  if (!raw) return undefined
  const url = URL.canParse(raw) ? new URL(raw) : undefined
  if (url?.protocol !== "https:" || nameOf(url.host) === nameOf(publicUrl.host) || LOOPBACK.has(nameOf(url.host))) throw new Error(`ZOREL_MCP_URL must be an https:// address with a name other than ZOREL_PUBLIC_URL's: ${raw}`)
  return new URL(url.origin)
}

// ZOREL_WEB_DIR: a folder with the web build's index.html. Set but wrong, the server refuses to start (never half a UI).
function webDirFrom(value: string | undefined): string | undefined {
  const dir = value?.trim()
  if (!dir) return undefined
  const root = resolve(dir)
  if (!existsSync(root) || !statSync(root).isDirectory() || !existsSync(join(root, "index.html"))) throw new Error(`ZOREL_WEB_DIR must be a folder with the web build's index.html: ${dir}`)
  return realpathSync(root)
}

// ZOREL_ALLOWED_ORIGINS: exact origins, comma-separated. Never "*": an origin that may use a person's cookie is named.
// Like the public URL, https (plain http only for this machine).
function allowedOriginsFrom(value: string | undefined, own: string): string[] {
  const out = new Set<string>()
  for (const raw of (value ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
    let u: URL
    try {
      u = new URL(raw)
    } catch {
      throw new Error(`ZOREL_ALLOWED_ORIGINS has something that isn't an origin: ${raw} (use https://host[:port], never *).`)
    }
    if (raw.includes("*") || u.origin === "null" || (u.protocol !== "https:" && !(u.protocol === "http:" && LOOPBACK.has(u.hostname))))
      throw new Error(`ZOREL_ALLOWED_ORIGINS: ${raw} must be an exact https:// origin (plain http only for localhost, no wildcards).`)
    if (u.origin !== own) out.add(u.origin)
  }
  return [...out]
}

// ZOREL_FOLDER_ROOTS: absolute folders, separated as in PATH (":"; ";" on Windows). Not the whole disk: listing is
// reading, free to any session of an admin, so a stolen one would map the server.
function folderRootsFrom(value: string | undefined): ReadonlyArray<string> {
  const roots = (value ?? "").split(delimiter).map((s) => s.trim()).filter(Boolean)
  for (const r of roots) {
    if (!isAbsolute(r)) throw new Error(`ZOREL_FOLDER_ROOTS must list absolute folders: ${r}`)
    if (resolve(r) === resolve(sep)) throw new Error("ZOREL_FOLDER_ROOTS can't be the whole disk (/): name the folders projects live in.")
  }
  return roots.length ? roots.map((r) => resolve(r)) : [homedir()]
}

// "0.0.0.0:4317", "[::]:4317", "4317" (all interfaces? no: a bare port listens on this machine only).
function splitListen(value: string): [string, string] {
  if (/^\d+$/.test(value)) return ["127.0.0.1", value]
  const v6 = /^\[([^\]]+)\]:(\d+)$/.exec(value)
  if (v6) return [v6[1]!, v6[2]!]
  const at = value.lastIndexOf(":")
  return at > 0 ? [value.slice(0, at), value.slice(at + 1)] : [value, "4317"]
}
