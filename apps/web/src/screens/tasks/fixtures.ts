// Test data: the wire shapes the engine sends.
import type { Agent, Approval, Chat, ChatStatus, Project, Routine, Suggestion, Task } from "./types"

export const task = (over: Partial<Task> = {}): Task => ({
  id: "t1",
  chatId: "c1",
  taskChatId: "tc1",
  agentId: "a1",
  byAgentId: null,
  title: "Do it",
  closed: null,
  outcome: null,
  projectId: null,
  chatTitle: "launch",
  createdAt: 1,
  updatedAt: 1,
  closedAt: null,
  ...over
})

export const status = (over: Partial<ChatStatus> = {}): ChatStatus => ({ chatId: "tc1", state: "running", agentId: "a1", label: "", unread: false, updatedAt: 1, waits: [], ...over })

export const ask = (chatId: string, agentId: string | undefined = "a1"): Approval =>
  ({ id: "ap1", chatId, agentId, kind: "tool", tool: "Read", args: "{}", summary: "", createdAt: 1, expiresAt: 2 }) as Approval

export const chat = (over: Partial<Chat> = {}): Chat =>
  ({
    id: "c1", projectId: null, agentIds: ["a2", "a1"], title: "launch", parentId: null, accountId: null, effort: null, access: null,
    model: "m", modelPinned: false, summary: "", summaryUntil: 0, learnedUntil: 0, position: null, worktree: null, agentWorktrees: {},
    resumeAt: null, preview: null, lastAt: 0, visibility: "private", people: [], createdAt: 0, ...over
  }) as Chat

export const agent = (id: string, over: Partial<Agent> = {}): Agent =>
  ({
    id, name: id, title: "", description: "", instructions: "", model: "claude-cli/sonnet", accountId: null, effort: null,
    failover: [], access: "workspace", permissions: { web: true, browser: true, grants: {}, always: [] }, archivedAt: null, tokenBudget: null, budgetPeriod: "month",
    replyTokens: null, memory: "ask", knowledge: "read", createdAt: 0, ...over
  }) as Agent

export const project = (id: string, name = id): Project => ({ id, name, brief: "", path: null, agentIds: [], teamIds: [], sharedBrowser: false, createdAt: 0 }) as Project

export const routine = (over: Partial<Routine> = {}): Routine =>
  ({ id: "r1", agentId: "a1", chatId: "rc1", name: "Morning brief", prompt: "", cron: "0 9 * * *", token: null, watch: null, enabled: true, nextRunAt: 2_000_000_000_000, lastRunAt: null, lastStatus: null, createdAt: 0, ...over }) as Routine

export const suggestion = (over: Partial<Suggestion> = {}): Suggestion =>
  ({ id: "s1", connector: "Google Calendar", kind: "meeting_soon", expiresAt: null, title: "Standup at 10:00", detail: "", state: "open", taskId: null, createdAt: 1, ...over }) as Suggestion
