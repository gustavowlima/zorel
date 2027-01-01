// Settings › Connectors and custom servers: the catalog, how a server is created and read back, and what a row says.
// Ported from apps/desktop/src/screens/settings/{connectors,servers}.rs.
import { accountName, addressIn, connectorsNamed } from "@zorel/client"
import type { McpServer, NewMcpServer, SignedIn, ToolInfo } from "../types"
import { isAdmin } from "./team"

export type Mode = "read" | "approve" | "auto"
export const MODES: readonly Mode[] = ["read", "approve", "auto"]

type CatalogAuth = "oauth" | "token" | "none"

export interface CatalogEntry {
  id: string
  name: string
  /** Its address (a hosted or a local server); empty for one that runs as a command. */
  url: string
  /** The command it runs (with its arguments), when it runs as one (Playwright); empty otherwise. */
  command: string
  auth: CatalogAuth
  /** Where a personal key is made, for a connector that takes one. */
  tokenUrl?: string
}

const hosted = (id: string, name: string, url: string): CatalogEntry => ({ id, name, url, command: "", auth: "oauth" })
const open = (id: string, name: string, url: string): CatalogEntry => ({ id, name, url, command: "", auth: "none" })

/** The catalog: hosted servers that sign in with OAuth, GitHub with a key, a few that need nothing. */
export const CATALOG: readonly CatalogEntry[] = [
  { id: "github", name: "GitHub", url: "https://api.githubcopilot.com/mcp/", command: "", auth: "token", tokenUrl: "https://github.com/settings/personal-access-tokens/new?name=Zorel&contents=write&pull_requests=write&issues=write" },
  hosted("notion", "Notion", "https://mcp.notion.com/mcp"),
  hosted("linear", "Linear", "https://mcp.linear.app/mcp"),
  hosted("atlassian", "Jira & Confluence", "https://mcp.atlassian.com/v1/mcp"),
  hosted("sentry", "Sentry", "https://mcp.sentry.dev/mcp"),
  hosted("vercel", "Vercel", "https://mcp.vercel.com"),
  hosted("supabase", "Supabase", "https://mcp.supabase.com/mcp"),
  hosted("stripe", "Stripe", "https://mcp.stripe.com"),
  hosted("todoist", "Todoist", "https://ai.todoist.net/mcp"),
  hosted("clickup", "ClickUp", "https://mcp.clickup.com/mcp"),
  hosted("monday", "monday.com", "https://mcp.monday.com/mcp"),
  hosted("airtable", "Airtable", "https://mcp.airtable.com/mcp"),
  hosted("intercom", "Intercom", "https://mcp.intercom.com/mcp"),
  hosted("canva", "Canva", "https://mcp.canva.com/mcp"),
  hosted("gamma", "Gamma", "https://mcp.gamma.app/mcp"),
  hosted("webflow", "Webflow", "https://mcp.webflow.com/mcp"),
  hosted("wix", "Wix", "https://mcp.wix.com/mcp"),
  hosted("paypal", "PayPal", "https://mcp.paypal.com/mcp"),
  hosted("square", "Square", "https://mcp.squareup.com/mcp"),
  open("huggingface", "Hugging Face", "https://huggingface.co/mcp"),
  open("context7", "Context7", "https://mcp.context7.com/mcp"),
  open("figma", "Figma", "http://127.0.0.1:3845/mcp"),
  { id: "playwright", name: "Playwright", url: "", command: "npx -y @playwright/mcp@latest", auth: "none" }
]

export type Category = "talk" | "dev" | "work" | "design" | "business"
export const CATEGORIES: readonly Category[] = ["talk", "dev", "work", "design", "business"]

/** Each catalog entry's category (a lookup, so a new connector is one line here). */
export const CATEGORY: Record<string, Category> = {
  whatsapp: "talk", telegram: "talk",
  "google-calendar": "work",
  github: "dev", sentry: "dev", vercel: "dev", supabase: "dev", context7: "dev", playwright: "dev", huggingface: "dev",
  notion: "work", linear: "work", atlassian: "work", todoist: "work", clickup: "work", monday: "work", airtable: "work", gamma: "work",
  figma: "design", canva: "design", webflow: "design", wix: "design",
  stripe: "business", paypal: "business", square: "business", intercom: "business"
}

/** The entries a marketplace search shows: in the category (or any) and with every typed word in the name, id or description. */
export function marketplaceList(entries: readonly CatalogEntry[], query: string, category: Category | "all", about: (id: string) => string = () => ""): CatalogEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return entries.filter((c) => (category === "all" || CATEGORY[c.id] === category) && words.every((w) => `${c.name} ${c.id} ${about(c.id)}`.toLowerCase().includes(w)))
}

/** The catalog entry a server was added from, if any. */
export function catalogOf(s: Pick<McpServer, "command" | "args" | "url">): CatalogEntry | undefined {
  const command = [s.command, ...s.args].join(" ")
  return CATALOG.find((c) => (c.url === "" ? command === c.command : s.url === c.url))
}

/** A connector's address in its row: its URL, or its command with its arguments. */
export const address = (s: Pick<McpServer, "command" | "args" | "url">): string => (s.url === "" ? `${s.command} ${s.args.join(" ")}` : s.url)

/** A command line as a program and its arguments (split on whitespace, as the engine runs it). */
const splitCommand = (line: string): { command: string; args: string[] } => {
  const [command = "", ...args] = line.split(/\s+/).filter(Boolean)
  return { command, args }
}

/** The body that connects a catalog entry: global, writes wait for approval; a key connector carries it as a bearer header. */
/** The body for a team's server as the person's own (`personal`), or as it was (the team's; on a desktop, the one person's). */
export const withScope = <B extends NewMcpServer>(body: B, personal: boolean): B => (personal ? { ...body, personal: true } : body)

/** May this person change or remove the connector: an admin the team's, only its person their own (same rule as the server's). */
export const mayManageConnector = (s: Pick<McpServer, "ownerId">, me: { id: string; role: string }): boolean => (s.ownerId === null ? isAdmin(me.role) : s.ownerId === me.id)

export function catalogBody(c: CatalogEntry, token?: string): NewMcpServer {
  const { command, args } = splitCommand(c.command)
  return {
    projectId: null,
    name: c.name,
    command,
    args,
    url: c.url,
    env: token === undefined ? {} : { Authorization: `Bearer ${token.trim()}` },
    mode: "approve",
    auth: c.auth === "oauth" ? "oauth" : "none"
  }
}

/** How a custom connector is reached: a command on this computer, or an address that asks for nothing, a key sent as a
 *  header, or a sign-in through the browser. */
export type Kind = "local" | "open" | "key" | "oauth"
export const isRemote = (kind: Kind): boolean => kind !== "local"

/** What the custom connector dialog collects. */
export interface NewConnector {
  kind: Kind
  name: string
  /** The command with its arguments (local) or the address (remote). */
  target: string
  /** NAME=value lines: the environment (local) or the headers (a remote with a key). */
  env: string
}

/** The entry of the store an agent's request names, by its name or address. */
export const entryAsked = (entries: readonly CatalogEntry[], asked: string): CatalogEntry | undefined => connectorsNamed(entries, asked)[0]

/** The custom connector form for what an agent asked for: an address comes with its host as the name and a sign-in, the usual way in; anything else is the name alone. */
export function askedForm(asked: string): NewConnector {
  const at = addressIn(asked)
  return at && URL.canParse(at) ? { kind: "oauth", name: new URL(at).hostname, target: at, env: "" } : { kind: "open", name: asked, target: "", env: "" }
}

/** NAME=value lines as a record (a line with no "=" or an empty name is dropped). */
function envOf(lines: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of lines.split(/\r?\n/)) {
    const at = line.indexOf("=")
    if (at < 0) continue
    const key = line.slice(0, at).trim()
    if (key !== "") out[key] = line.slice(at + 1).trim()
  }
  return out
}

/** The body that creates a custom connector: a command (its first word, then its arguments) or an address, the
 *  environment or headers as NAME=value lines (a sign-in carries none), approve mode. `project` makes it one project's. */
export function connectorBody(c: NewConnector, project: string | null): NewMcpServer {
  const env = c.kind === "local" || c.kind === "key" ? envOf(c.env) : {}
  const auth = c.kind === "oauth" ? "oauth" : "none"
  if (isRemote(c.kind)) return { projectId: project, name: c.name, command: "", args: [], url: c.target.trim(), env, mode: "approve", auth }
  const { command, args } = splitCommand(c.target)
  return { projectId: project, name: c.name, command, args, url: "", env, mode: "approve", auth }
}

/** What a copied MCP config says: the first server of `{ "mcpServers": { name: { ... } } }` (or of the bare
 *  `{ name: { ... } }`), a command with its args and env, or a URL with its headers. Undefined when it isn't such JSON. */
export function parsePasted(text: string): NewConnector | undefined {
  let root: unknown
  try {
    root = JSON.parse(text.trim())
  } catch {
    return undefined
  }
  const object = (v: unknown): Record<string, unknown> | undefined => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined)
  const top = object(root)
  const servers = object(top?.mcpServers ?? top)
  const first = servers ? Object.entries(servers)[0] : undefined
  const server = object(first?.[1])
  if (!first || !server) return undefined
  const name = first[0]
  const lines = (v: unknown) =>
    Object.entries(object(v) ?? {})
      .map(([k, x]) => `${k}=${typeof x === "string" ? x : ""}`)
      .join("\n")
  if (typeof server.url === "string") {
    const headers = lines(server.headers)
    return { kind: headers === "" ? "open" : "key", name, target: server.url, env: headers }
  }
  if (typeof server.command !== "string") return undefined
  const args = Array.isArray(server.args) ? server.args.filter((a): a is string => typeof a === "string").join(" ") : ""
  return { kind: "local", name, target: `${server.command} ${args}`.trim(), env: lines(server.env) }
}

/** A tool is hidden from the agents when its server is read-only and the tool writes or is sensitive. */
export const hiddenInReadMode = (readOnly: boolean, cls: ToolInfo["cls"]): boolean => readOnly && cls !== "read"

/** What a test of a server said: that it is checking, why it couldn't connect, or the tools it offers. */
export type Tested = { kind: "checking" } | { kind: "failed"; error: string } | { kind: "tools"; tools: readonly ToolInfo[] }

/** What a connected catalog row says about its state (an icon and a word, never colour alone). */
export type RowState = "waiting" | "attention" | "notSignedIn" | "connected"

export function rowState(s: Pick<McpServer, "id" | "auth"> & { envKeys?: readonly string[] }, signed: Pick<SignedIn, "signedIn" | "refused">, waitingId: string | undefined): RowState {
  if (waitingId === s.id) return "waiting"
  if (signed.refused.includes(s.id)) return "attention"
  // An OAuth server never signed in: finish setting it up.
  if (s.auth === "oauth" && !signed.signedIn.includes(s.id)) return "notSignedIn"
  // A key connector: each person connects with their own key (the server lists who did).
  if (s.auth !== "oauth" && (s.envKeys?.length ?? 0) > 0 && !signed.signedIn.includes(s.id)) return "notSignedIn"
  return "connected"
}

/** Custom connectors: the global ones that are not from the catalog (a project's own are on its page). */
export const customServers = (servers: readonly McpServer[]): McpServer[] => servers.filter((s) => s.projectId === null && catalogOf(s) === undefined)

/** A catalog entry's server in the list, if it is connected. */
export const connectedOf = (servers: readonly McpServer[], c: CatalogEntry): McpServer | undefined => servers.find((s) => catalogOf(s)?.id === c.id)

/** A service's accounts, each a connector of its own: the person's first, then the team's, in the order they were connected (a project's own are on its page). */
export const accountsOf = <S extends McpServer>(servers: readonly S[], c: CatalogEntry): S[] =>
  servers.filter((s) => s.projectId === null && catalogOf(s)?.id === c.id).sort((a, b) => Number(a.ownerId === null) - Number(b.ownerId === null) || a.createdAt - b.createdAt)

/** What the person called this account ("Work" of "GitHub · Work"); undefined for the first one, which has the service's own name. */
export function accountLabel(c: CatalogEntry, s: Pick<McpServer, "name">): string | undefined {
  if (s.name === c.name) return undefined
  const prefix = accountName(c.name, "")
  return s.name.startsWith(prefix) ? s.name.slice(prefix.length) : s.name
}

/** Is there already an account of this service with that name (`except`: the one being renamed)? */
export const accountTaken = (accounts: readonly Pick<McpServer, "id" | "name">[], c: CatalogEntry, account: string, except?: string): boolean =>
  accounts.some((s) => s.id !== except && s.name.toLowerCase() === accountName(c.name, account).toLowerCase())

/** The body that connects one more account of a service. */
export const accountBody = (c: CatalogEntry, account: string, token?: string): NewMcpServer => ({ ...catalogBody(c, token), name: accountName(c.name, account) })

/** The entries by category, in the order of `CATEGORIES`, skipping a category with none (a connector nobody classified goes with work). */
export function byCategory(entries: readonly CatalogEntry[]): { category: Category; entries: CatalogEntry[] }[] {
  return CATEGORIES.map((category) => ({ category, entries: entries.filter((c) => (CATEGORY[c.id] ?? "work") === category) })).filter((g) => g.entries.length > 0)
}

/** Google Calendar is not an MCP server: Zorel signs in to it itself (the Agenda uses it too). It sits in the same lists as a
 * connector, and connecting it runs that sign-in. `name` is the one the person reads. */
export const GOOGLE_ID = "google-calendar"
export const googleEntry = (name: string): CatalogEntry => ({ id: GOOGLE_ID, name, url: "", command: "", auth: "oauth" })
/** Nor are these: Zorel talks to them itself, so that people reach the agents there. */
export const WHATSAPP: CatalogEntry = { id: "whatsapp", name: "WhatsApp", url: "", command: "", auth: "none" }
export const TELEGRAM: CatalogEntry = { id: "telegram", name: "Telegram", url: "", command: "", auth: "token", tokenUrl: "https://t.me/BotFather" }
/** The ones Zorel runs itself: one connection each, made and kept in its own way. */
export const OWN: ReadonlySet<string> = new Set([GOOGLE_ID, WHATSAPP.id, TELEGRAM.id])
