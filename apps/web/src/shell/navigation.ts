// Where each thing lives in the app's routes (routes.tsx is the source of screens). The GPUI app navigates with a Route
// enum; the page navigates with paths, built only here.
import type { MessageKey } from "@zorel/i18n"
import { Clock, Brain, Calendar, CommentIcon, Folder, House, ListCheck, Agent, Layers, type ZIcon } from "@zorel/icons"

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
  usage: "/usage"
} as const

export interface Place {
  id: string
  label: MessageKey
  icon: ZIcon
  /** The route it opens, as `routes.tsx` names it (without "/*"). */
  path: string
  /** It lives beside the column of projects and channels. */
  lists?: boolean
}

/** The rail's places, in their default order: the rows, their look and the open-place mark all read this. */
export const PLACES: readonly Place[] = [
  { id: "nav-home", label: "nav.homeScreen", icon: House, path: "" },
  { id: "nav-chats", label: "nav.chats", icon: CommentIcon, path: "chat", lists: true },
  { id: "nav-projects", label: "nav.projects", icon: Folder, path: "projects", lists: true },
  { id: "nav-tasks", label: "nav.tasks", icon: ListCheck, path: "tasks" },
  { id: "nav-agenda", label: "nav.agenda", icon: Calendar, path: "agenda" },
  { id: "nav-agents", label: "nav.agents", icon: Agent, path: "agents" },
  { id: "nav-routines", label: "nav.routines", icon: Clock, path: "routines" },
  { id: "nav-memory", label: "nav.memory", icon: Brain, path: "memory" },
  { id: "nav-artifacts", label: "nav.artifacts", icon: Layers, path: "artifacts" }
]

/**
 * The place a location belongs to, for the open-place mark: a project's new chat (home with a project) is a chat; each
 * place stays current on its inner pages (building an agent keeps Agents current).
 */
export function placeOf(pathname: string, search: string): string | undefined {
  const first = pathname.split("/")[1] ?? ""
  if (first === "" && new URLSearchParams(search).has("project")) return "nav-chats"
  return PLACES.find((p) => p.path === first)?.id
}

/** The chat a location shows, if any. */
export const chatOf = (pathname: string): string | undefined => /^\/chat\/([^/]+)/.exec(pathname)?.[1]

/** The project whose new-chat Home a location shows. */
export const homeProjectOf = (pathname: string, search: string): string | undefined =>
  pathname === "/" ? (new URLSearchParams(search).get("project") ?? undefined) : undefined

/** The project whose page a location shows. */
export const projectOf = (pathname: string): string | undefined => /^\/projects\/([^/]+)/.exec(pathname)?.[1]
