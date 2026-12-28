// What the Tasks screen reads: the tasks and the lists a task's live state and the dialog's choices come from, kept
// fresh by the engine's changes; the live statuses and approvals; the person's suggestions.
import { useEffect, useState } from "react"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import type { Agent, Approval, Chat, ChatStatus, Project, Routine, Suggestion, Task, Wait } from "./types"

export interface TasksData {
  open: Task[]
  closed: Task[]
  agents: Agent[]
  chats: Chat[]
  projects: Project[]
  routines: Routine[]
}

export function useTasksData() {
  return useResource(async (): Promise<TasksData> => {
    const [open, closed, agents, chats, projects, routines] = await Promise.all([
      engine.tasks.open(),
      engine.tasks.closed(),
      engine.agents.list(),
      engine.tasks.chats(),
      engine.tasks.projects(),
      engine.tasks.routines()
    ])
    return { open: [...open], closed: [...closed], agents: [...agents], chats: [...chats], projects: [...projects], routines: [...routines] }
  }, ["tasks", "chats", "agents", "projects", "routines"], "tasks.overview")
}

/** The open suggestions (the engine's tasks change brings them again). A failed read shows none, and says why in the console. */
export function useSuggestions() {
  return useResource(async (): Promise<Suggestion[]> => {
    try {
      return (await engine.tasks.suggestions()).filter((s) => s.state === "open")
    } catch (error) {
      console.error("suggestions:", error)
      return []
    }
  }, ["tasks"], "tasks.suggestions")
}

const NO_WAITS: readonly Wait[] = []

/** Each chat's last status and the open approvals: what a task's live state is derived from. */
export function useLive() {
  const [statuses, setStatuses] = useState<Record<string, ChatStatus>>({})
  const [approvals, setApprovals] = useState<Approval[]>([])
  useEffect(() => {
    let alive = true
    let reading = false
    let again = false
    // A burst of statuses costs two reads, not one each.
    const readApprovals = () => {
      if (reading) {
        again = true
        return
      }
      reading = true
      engine.tasks
        .approvals()
        .then((all) => alive && setApprovals([...all]))
        .catch((error) => console.error("approvals:", error))
        .finally(() => {
          reading = false
          if (again && alive) {
            again = false
            readApprovals()
          }
        })
    }
    readApprovals()
    const stop = engine.tasks.statuses(
      (status) => {
        setStatuses((all) => ({ ...all, [status.chatId]: status }))
        readApprovals()
      },
      (error) => console.error("status:", error)
    )
    return () => {
      alive = false
      stop()
    }
  }, [])
  const left = useResource(engine.tasks.runningWaits, ["tasks"], "waits").state // commands agents left running (spec 063)
  return { statuses, approvals, running: left.kind === "ready" ? left.data : NO_WAITS }
}
