// Per-agent permissions (ARCHITECTURE §9.2): which MCP tools an agent sees and which
// wait for the person, whether it may use the browser, and the "always allow" rules it was given. `access`
// (files and shell) stays the engine's sandbox; this covers everything that reaches past the folder.
import { type Access, type AgentPermissions, DEFAULT_PERMISSIONS, type Grant, MAX_ACCESS_HOSTS, normalizeAccessHost, type McpServer, type ToolInfo } from "@zorel/contracts"
import { connectorsNamed } from "@zorel/contracts/connector-name"
import type { MessageKey } from "@zorel/i18n"

export const permissionsOf = (agent: { permissions?: AgentPermissions } | undefined): AgentPermissions => agent?.permissions ?? DEFAULT_PERMISSIONS

// A server the agent was given nothing for follows the server's own mode.
// A connector the agent was given nothing for (a new one) is no access until granted: reading and writing are choices
// made per agent. A server in read mode caps every agent at reading, whatever it was given.
export const grantFor = (p: AgentPermissions, server: Pick<McpServer, "id" | "mode">): Grant => {
  const given = p.grants[server.id] ?? "none"
  return server.mode === "read" && given === "write" ? "read" : given
}

// What an agent can reach, in a few words for the router (spec 035 FR-1.4): "Linear (read-only), GitHub, web".
export const reachOf = (agent: { permissions?: AgentPermissions } | undefined, servers: ReadonlyArray<Pick<McpServer, "id" | "mode" | "name">>): string => {
  const p = permissionsOf(agent)
  const GRANT_WORDS: Record<Grant, string | null> = { none: null, read: " (read-only)", write: "" }
  const connectors = servers.flatMap((s) => {
    const word = GRANT_WORDS[grantFor(p, s)]
    return word === null ? [] : [`${s.name}${word}`]
  })
  return [...connectors, ...(p.web ? ["web"] : []), ...(p.browser ? ["browser"] : [])].join(", ")
}

interface ToolRoute {
  readonly expose: boolean
  readonly approve: boolean
  readonly alwaysKey: string // the rule "Always allow" saves
}

// One MCP tool for this agent. Destructive tools ask unless the server is trusted ("auto") or the person allowed
// this tool for good; writing tools ask on an "approve" server or when the agent asks first.
export function mcpRoute(p: AgentPermissions, server: Pick<McpServer, "id" | "mode">, tool: Pick<ToolInfo, "name" | "cls">, askFirst: boolean): ToolRoute {
  const grant = grantFor(p, server)
  const alwaysKey = `${server.id}:${tool.name}`
  const expose = grant === "write" || (grant === "read" && tool.cls === "read")
  // "Ask first" covers every tool that isn't a read, a sensitive one on an "auto" server too.
  const asks = (tool.cls === "sensitive" && server.mode !== "auto") || (tool.cls === "write" && server.mode === "approve") || (tool.cls !== "read" && askFirst)
  return { expose, approve: expose && asks && !p.always.includes(alwaysKey), alwaysKey }
}

// Clicks whose words commit to something in the world (buying, posting, deleting…) always wait for the person,
// whatever the access level, and can't be allowed for good.
export const RISKY = /\b(buy|pay|purchase|checkout|order|place order|publish|post|send|submit|confirm|delete|remove|transfer|donate|subscribe|book|sign up|comprar|pagar|publicar|enviar|confirmar|apagar|excluir|remover|transferir|assinar)\b/i

// `names`: what the action commits to as the page names it (browser.ts actionNames), not the agent's own label.
// Names that only resolve on the local network: mDNS (.local), home and office zones (.lan, .internal, .home.arpa).
const LOCAL_NAMES = [".local", ".lan", ".internal", ".home.arpa"]
// A host on the local network (not this computer): a router's page, a NAS, a cloud's metadata service. An agent's own
// servers stay on 127.0.0.1/localhost and don't ask.
export function privateHost(url: unknown): boolean {
  if (typeof url !== "string" || !url.trim()) return false // a click or a key has no address
  let host: string
  try {
    host = new URL(String(url).includes("://") ? String(url) : `https://${url}`).hostname.toLowerCase().replace(/^\[|\]$/g, "")
  } catch {
    return false
  }
  if (host === "localhost" || /^127\./.test(host) || host === "::1") return false
  return /^(10\.|192\.168\.|169\.254\.|0\.0\.0\.0$|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || /^(fc|fd|fe80)/.test(host) || LOCAL_NAMES.some((suffix) => host.endsWith(suffix)) || !host.includes(".")
}

export function browserRoute(p: AgentPermissions, args: Record<string, unknown>, writes: boolean, askFirst: boolean, names = ""): { approve: boolean; alwaysKey: string | null } {
  const label = typeof args.element === "string" ? args.element : ""
  if (RISKY.test(`${label} ${names}`)) return { approve: true, alwaysKey: null }
  if (privateHost(args.url)) return { approve: true, alwaysKey: null } // opening a local-network page always asks
  if (writes && askFirst) return { approve: !p.always.includes("browser"), alwaysKey: "browser" }
  return { approve: false, alwaysKey: null }
}

// An agent asking for more than it has (zorel_request_access): the person approves on a card.
export const REQUEST_ACCESS_TOOL = {
  name: "zorel_request_access",
  description:
    "Ask the user for access you don't have. what = 'web' (search and read pages); 'browser' (your own browser); a connector's or service's name (Notion, Gmail, GitHub…), or the address of an MCP server the user gave you (https://…/mcp, the address alone), with level 'read' or 'write': when it isn't connected yet the user gets a Connect card, so call this instead of only explaining; 'hosts' with hosts: [...] (sites your shell commands may reach through the sandbox: a domain such as api.example.com, a wildcard such as *.example.com, or an IPv4 address, each with an optional :port); or 'full' (the whole computer, without the sandbox). Say why in reason. The user approves or declines on a card; when granted, Zorel starts your next turn by itself with the access in place.",
  inputSchema: {
    properties: {
      what: { type: "string" },
      level: { type: "string", enum: ["read", "write"] },
      hosts: { type: "array", items: { type: "string" }, maxItems: MAX_ACCESS_HOSTS },
      reason: { type: "string" }
    },
    required: ["what", "reason"]
  },
  writes: true
} as const

// What the agent asks for, as the tool's arguments give it.
export interface AccessAsk {
  readonly what: string
  readonly level?: string | undefined
  readonly hosts?: unknown
}
// What the card says the change is: a catalog key and its values, worded in each person's language (approval-words).
export interface AccessPhrase {
  readonly key: MessageKey
  readonly params?: Readonly<Record<string, string>> | undefined
}
// The change a request asks for: the agent's new permissions and access level, and what the card says it does.
export interface AccessChange {
  readonly label: string // the English summary the model and the logs read
  readonly phrase: AccessPhrase
  readonly next: AgentPermissions
  readonly access: Access
  readonly sites?: ReadonlyArray<string> | undefined // "hosts" only: the sites the card lists
}

// What a request comes to: a change to ask the person about, a reason it can't be asked (unknown connector, nothing to
// add, a site that isn't one: `why` is words for the model), or a service that isn't connected at all.
export type AccessOutcome =
  | ({ readonly _tag: "change" } & AccessChange)
  | { readonly _tag: "refused"; readonly why: string }
  | { readonly _tag: "missing"; readonly service: string }

export function accessChange(agent: { readonly access: Access; readonly permissions?: AgentPermissions }, ask: AccessAsk, servers: ReadonlyArray<Pick<McpServer, "id" | "name" | "mode">>): AccessOutcome {
  const result = requested(agent, ask, servers)
  if (typeof result === "string") return { _tag: "refused", why: result }
  return "missing" in result ? { _tag: "missing", service: result.missing } : { _tag: "change", ...result }
}

function requested(agent: { readonly access: Access; readonly permissions?: AgentPermissions }, ask: AccessAsk, servers: ReadonlyArray<Pick<McpServer, "id" | "name" | "mode">>): AccessChange | string | { readonly missing: string } {
  const p = permissionsOf(agent)
  const keep = { next: p, access: agent.access }
  const w = ask.what.trim().toLowerCase()
  if (w === "web") return p.web ? "You already have web access." : { ...keep, label: "use the web", phrase: { key: "approval.titles.accessWeb" }, next: { ...p, web: true } }
  if (w === "browser") return p.browser ? "You already have a browser." : { ...keep, label: "use its own browser", phrase: { key: "approval.titles.accessBrowser" }, next: { ...p, browser: true } }
  if (w === "full") return agent.access === "full" ? "You already have full access." : { ...keep, label: "use full access (the whole computer, without the sandbox)", phrase: { key: "approval.titles.accessFull" }, access: "full" }
  if (w === "hosts") return hostsChange(p, keep.access, ask.hosts)
  const [s, ...others] = connectorsNamed(servers, w)
  if (!s) return { missing: ask.what.trim() }
  if (others.length > 0) return `${ask.what.trim()} has more than one account. Ask for one by its name: ${[s, ...others].map((x) => x.name).join(", ")}.`
  const want: Grant = ask.level === "write" ? "write" : "read"
  const have = grantFor(p, s)
  if (have === want || have === "write") return `You already have ${have} access to ${s.name}.`
  const phrase: AccessPhrase = { key: want === "write" ? "approval.titles.accessWrite" : "approval.titles.accessRead", params: { connector: s.name } }
  return { ...keep, label: `${want === "write" ? "read and write" : "read"} ${s.name}`, phrase, next: { ...p, grants: { ...p.grants, [s.id]: want } } }
}

// The sites to add to the agent's list: each one a site, the list capped, and nothing already on it asked again.
function hostsChange(p: AgentPermissions, access: Access, hosts: unknown): AccessChange | string {
  if (!Array.isArray(hosts) || hosts.length === 0) return `Name the sites in hosts, e.g. ["registry.npmjs.org"]: a domain, a *.domain wildcard or an IPv4 address, each with an optional :port.`
  if (hosts.length > MAX_ACCESS_HOSTS) return `Too many sites in one request: ask for ${MAX_ACCESS_HOSTS} at most.`
  const bad = hosts.filter((h) => typeof h !== "string" || normalizeAccessHost(h) === undefined)
  if (bad.length) return `Not a site: ${bad.map(String).join(", ")}. Use a domain, a *.domain wildcard or an IPv4 address, each with an optional :port (no scheme or path).`
  const asked = [...new Set((hosts as string[]).map((h) => normalizeAccessHost(h)!))]
  const have = p.hosts ?? []
  const added = asked.filter((h) => !have.includes(h))
  if (added.length === 0) return "You can already reach those sites."
  if (have.length + added.length > MAX_ACCESS_HOSTS) return `The list holds ${MAX_ACCESS_HOSTS} sites at most (it has ${have.length}). Ask for fewer.`
  return { label: `reach ${added.join(", ")}`, phrase: { key: "approval.titles.accessHosts", params: { sites: added.join(", ") } }, next: { ...p, hosts: [...have, ...added] }, access, sites: added }
}

// What the sites change for this agent, when they change nothing: at full access there is no sandbox; only a Claude Code
// session reads the list; and a computer without a command sandbox (Windows, Linux without bubblewrap) has none.
export function sitesNote(access: Access, provider: string, sandboxed: boolean): string | undefined {
  if (access === "full") return "At full access there is no sandbox, so these sites change nothing."
  if (provider !== "claude-cli") return "Only Claude Code sessions read this list yet, so these sites change nothing for this agent's engine."
  if (!sandboxed) return "This computer has no command sandbox, so these sites change nothing: a command that reaches the network asks the person first."
  return undefined
}

// A rule saved by "Always allow" (deduplicated, newest last, capped like the schema).
export const withAlways = (p: AgentPermissions, key: string): AgentPermissions => (p.always.includes(key) ? p : { ...p, always: [...p.always, key].slice(-200) })
