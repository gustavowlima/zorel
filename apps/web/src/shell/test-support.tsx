// Helpers for tests of the shell and the screens that read it: a ShellData with sensible empties.
import type { ReactNode } from "react"
import { reviewItems } from "./rules"
import { MemoryRouter } from "react-router"
import { ShellContext, type ShellData } from "./store"
import type { Agent, Approval, Chat, ChatStatus, Project, Task, Team } from "./types"

export const agent = (id: string, name: string, over: Partial<Agent> = {}) =>
  ({ id, name, title: "", model: `claude-cli/${id}`, archivedAt: null, color: null, ...over }) as unknown as Agent
export const chat = (id: string, title: string, over: Partial<Chat> = {}) =>
  ({ id, title, projectId: null, parentId: null, agentIds: [], model: "claude-cli/sonnet", position: null, lastAt: null, createdAt: 1, ...over }) as unknown as Chat
export const project = (id: string, name: string) => ({ id, name, agentIds: [], teamIds: [] }) as unknown as Project
export const team = (id: string, over: Partial<Team> = {}): Team =>
  ({ id, projectId: null, name: id, handle: id, agentIds: [], createdAt: 0, updatedAt: 0, ...over })
export const status = (chatId: string, state: ChatStatus["state"], over: Partial<ChatStatus> = {}) =>
  ({ chatId, state, label: "", agentId: null, unread: false, updatedAt: 0, ...over }) as unknown as ChatStatus
export const approval = (id: string, over: Record<string, unknown> = {}) =>
  ({ id, chatId: "c1", agentId: "a1", kind: "tool", tool: "browser", summary: "Open the page", args: "{}", cwd: null, alwaysKey: null, proposal: null, runStepId: null, createdAt: Date.now(), expiresAt: Date.now() + 1000, ...over }) as unknown as Approval
export const task = (id: string, over: Record<string, unknown> = {}) =>
  ({ id, title: `Task ${id}`, agentId: "a1", chatId: "c1", taskChatId: null, closed: null, outcome: "done", updatedAt: 1, closedAt: null, chatTitle: "Plan", ...over }) as unknown as Task

export function shellData(over: Partial<ShellData> = {}): ShellData {
  const needsYou = over.needsYou ?? []
  const reviews = over.reviews ?? reviewItems(needsYou, [], over.tasks ?? [])
  return {
    loaded: true,
    chats: [],
    projects: [],
    agents: [],
    teams: [],
    models: [],
    statuses: new Map(),
    approvals: needsYou,
    needsYou,
    tasks: [],
    desk: { asked: true, available: false, numbers: [], conversationOf: new Map() },
    reviews,
    reviewsLoading: false,
    pending: reviews.length,
    reload: () => {},
    reloadChats: () => {},
    reloadProjects: () => {},
    reloadApprovals: () => {},
    ...over
  }
}

export function Shell({ data, children, at = "/" }: { data?: Partial<ShellData>; children: ReactNode; at?: string }) {
  return (
    <MemoryRouter initialEntries={[at]}>
      <ShellContext.Provider value={shellData(data)}>{children}</ShellContext.Provider>
    </MemoryRouter>
  )
}
