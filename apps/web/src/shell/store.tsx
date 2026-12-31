// What every screen of a workspace reads (the GPUI Store): the lists the engine keeps, each chat's status, the open
// approvals and the tasks, kept fresh by the engine's `changes` and `subscribeStatus` streams. One provider, at the
// root, so the sidebar, Home and the inbox never disagree.
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react"
import { engine } from "../engine"
import { platform } from "../platform"
import { setBadge } from "../platform/web-app"
import { useResource } from "../state/resource"
import { reviewItems, type ReviewItem } from "./rules"
import type { Agent, Approval, Chat, ChatStatus, ModelInfo, Project, Statuses, Task, Team } from "./types"

export interface ShellData {
  /** The lists arrived (chats, projects and agents): until then a screen shows skeletons, never "nothing here". */
  loaded: boolean
  /** Why the lists could not be read (the engine did not answer), until a read works. */
  failed?: string
  chats: readonly Chat[]
  projects: readonly Project[]
  agents: readonly Agent[]
  teams: readonly Team[]
  models: readonly ModelInfo[]
  statuses: Statuses
  /** Every open approval, and the ones the person decides (all of them, agent proposals included). */
  approvals: readonly Approval[]
  needsYou: readonly Approval[]
  tasks: readonly Task[]
  reviews: readonly ReviewItem[]
  reviewsLoading: boolean
  retryReviews?: (() => void) | undefined
  pending: number
  /** Reads those lists again (Try again, after `failed`). */
  reload: () => void
  reloadChats: () => void
  reloadProjects: () => void
  reloadApprovals: () => void
}

const EMPTY: ShellData = {
  loaded: false,
  chats: [],
  projects: [],
  agents: [],
  teams: [],
  models: [],
  statuses: new Map(),
  approvals: [],
  needsYou: [],
  tasks: [],
  reviews: [],
  reviewsLoading: true,
  pending: 0,
  reload: () => {},
  reloadChats: () => {},
  reloadProjects: () => {},
  reloadApprovals: () => {}
}

export const ShellContext = createContext<ShellData>(EMPTY)
export const useShell = () => useContext(ShellContext)

const ready = <T,>(state: { kind: string; data?: T }, fallback: T): T => (state.kind === "ready" ? (state as { data: T }).data : fallback)

export function ShellProvider({ children }: { children: ReactNode }) {
  const chats = useResource(() => engine.workspaces.chats(), ["chats"], "chats")
  const projects = useResource(() => engine.workspaces.projects(), ["projects"])
  const agents = useResource(() => engine.agents.list(), ["agents"], "agents")
  const teams = useResource(() => engine.workspaces.teams(), ["teams"], "teams")
  const tasks = useResource(() => engine.approvals.openTasks(), ["tasks"])
  const models = useResource(() => engine.workspaces.models(), [], "models")
  const checks = useResource(() => engine.approvals.uncertainSteps(), ["routines"])
  const approvals = useResource(() => engine.approvals.open())
  const [statuses, setStatuses] = useState<Statuses>(new Map())

  // Approvals come and go with statuses: a burst of statuses costs one read.
  const reloadApprovals = useRef(approvals.reload)
  reloadApprovals.current = () => { approvals.reload(); checks.reload() }
  const reloadChats = useRef(chats.reload)
  reloadChats.current = chats.reload
  const known = useRef(new Set<string>())
  known.current = new Set(ready(chats.state, []).map((c) => c.id))
  const loadedOnce = useRef(false)
  loadedOnce.current = chats.state.kind === "ready"

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = engine.workspaces.watchStatuses(
      (status: ChatStatus) => {
        setStatuses((current) => new Map(current).set(status.chatId, status))
        // A chat it doesn't know: the list is read again (before the first load, that load brings it).
        if (loadedOnce.current && !known.current.has(status.chatId)) reloadChats.current()
        clearTimeout(timer)
        timer = setTimeout(() => reloadApprovals.current(), 150)
      },
      (error) => console.warn("a chat status did not decode", error)
    )
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [])

  const value = useMemo<ShellData>(() => {
    const agentList = ready(agents.state, [])
    const approvalList = ready(approvals.state, [])
    // Every approval waits on the person, an agent's proposal of a new agent too (spec 042).
    const visible = approvalList
    const taskList = ready(tasks.state, [])
    const reviews = reviewItems(visible, ready(checks.state, []), taskList)
    const failedReviews = [tasks, checks, approvals].filter((r) => r.state.kind === "failed")
    const failure = [chats, projects, agents, approvals].map((r) => r.state).find((s) => s.kind === "failed")
    return {
      failed: failure?.kind === "failed" ? failure.message : undefined,
      loaded: chats.state.kind === "ready" && projects.state.kind === "ready" && agents.state.kind === "ready" && approvals.state.kind === "ready",
      chats: ready(chats.state, []),
      projects: ready(projects.state, []),
      agents: agentList,
      teams: ready(teams.state, []),
      models: ready(models.state, []),
      statuses,
      approvals: approvalList,
      needsYou: visible,
      tasks: taskList,
      reviews,
      reviewsLoading: [tasks, checks, approvals].some((r) => r.state.kind === "loading"),
      retryReviews: failedReviews.length ? () => failedReviews.forEach((r) => { r.reload() }) : undefined,
      pending: reviews.length,
      reload: () => {
        for (const list of [chats, projects, agents, approvals]) list.reload()
      },
      reloadChats: chats.reload,
      reloadProjects: projects.reload,
      reloadApprovals: approvals.reload
    }
  }, [chats, projects, agents, teams, tasks, models, approvals, checks, statuses])

  useEffect(() => {
    if (platform.kind === "web" && value.loaded) setBadge(value.pending)
  }, [value.loaded, value.pending])

  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>
}
