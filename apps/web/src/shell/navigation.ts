// Where each thing lives in the app's routes (routes.tsx is the source of screens). The GPUI app navigates with a Route
// enum; the page navigates with paths, built only here.
import type { MessageKey } from "@zorel/i18n"
import { Headset, Clock, Brain, Calendar, Chart, CommentIcon, Folder, Gear, House, ListCheck, Agent, Layers, type ZIcon } from "@zorel/icons"

export const paths = {
  home: (projectId?: string | null) => (projectId ? `/?project=${encodeURIComponent(projectId)}` : "/"),
  chat: (id: string, at?: string) => `/chat/${id}${at ? `?at=${encodeURIComponent(at)}` : ""}`,
  project: (id: string) => `/projects/${id}`,
  agent: (id: string) => `/agents/${id}`,
  inbox: "/inbox",
  agents: "/agents",
  settings: "/settings",
  /** The connectors page, ready to connect what an agent asked for: a service's name or an MCP server's address. */
  connect: (service: string) => `/settings/connectors?connect=${encodeURIComponent(service)}`,
  usage: "/usage",
  /** Customer conversations, or one of them. */
  desk: (conversationId?: string) => (conversationId ? `/desk/${conversationId}` : "/desk"),
  connectors: "/settings/connectors"
} as const

export interface Place {
  id: string
  label: MessageKey
  icon: ZIcon
  /** The route it opens, as `routes.tsx` names it (without "/*"). */
  path: string
  /** It lives beside the column of projects and channels. */
  lists?: boolean
  /** Its own list stands in that column (SideColumn). */
  menu?: boolean
  /** Shown only where a WhatsApp number can be linked, or is (`hasDesk`). */
  needs?: "desk"
  /** The place that holds it on a computer, where it has no icon of its own (on a phone it is in More). */
  inside?: string
  /** It looks after the app, not the work: after the others in More. */
  tool?: boolean
}

/** The rail's places, in their default order: the rows, their look and the open-place mark all read this. */
export const PLACES: readonly Place[] = [
  { id: "nav-home", label: "nav.homeScreen", icon: House, path: "" },
  { id: "nav-chats", label: "nav.chats", icon: CommentIcon, path: "chat", lists: true },
  { id: "nav-projects", label: "nav.projects", icon: Folder, path: "projects", inside: "nav-chats" },
  { id: "nav-desk", label: "nav.desk", icon: Headset, path: "desk", menu: true, needs: "desk" },
  { id: "nav-tasks", label: "nav.tasks", icon: ListCheck, path: "tasks" },
  { id: "nav-agenda", label: "nav.agenda", icon: Calendar, path: "agenda" },
  { id: "nav-agents", label: "nav.agents", icon: Agent, path: "agents" },
  { id: "nav-routines", label: "nav.routines", icon: Clock, path: "routines" },
  { id: "nav-memory", label: "nav.memory", icon: Brain, path: "memory" },
  { id: "nav-artifacts", label: "nav.artifacts", icon: Layers, path: "artifacts" },
  { id: "nav-usage", label: "nav.usage", icon: Chart, path: "usage", tool: true },
  { id: "nav-settings", label: "nav.settings", icon: Gear, path: "settings", tool: true, menu: true }
]

/**
 * The place a location belongs to, for the open-place mark: a project's new chat (home with a project) is a chat; each
 * place stays current on its inner pages (building an agent keeps Agents current). Projects live in the column beside the chats:
 * going from a project to one of its chats and back stays in one place.
 */
export function placeOf(pathname: string, search: string): string | undefined {
  const first = pathname.split("/")[1] ?? ""
  if (first === "" && new URLSearchParams(search).has("project")) return "nav-chats"
  const place = PLACES.find((p) => p.path === first)
  return place?.inside ?? place?.id
}

/** The chat a location shows, if any. */
export const chatOf = (pathname: string): string | undefined => /^\/chat\/([^/]+)/.exec(pathname)?.[1]

/** The project whose new-chat Home a location shows. */
export const homeProjectOf = (pathname: string, search: string): string | undefined =>
  pathname === "/" ? (new URLSearchParams(search).get("project") ?? undefined) : undefined

/** The project whose page a location shows. */
export const projectOf = (pathname: string): string | undefined => /^\/projects\/([^/]+)/.exec(pathname)?.[1]
