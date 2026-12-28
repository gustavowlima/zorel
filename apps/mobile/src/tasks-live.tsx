// The person's tasks (spec 027, spec 030 FR-003), shared by Tarefas, Notificações, a channel's options and the one
// count: the open ones and the closed ones (newest first), read again on every new connection and when someone changed
// the tasks ("tasks"), with the commands agents left running. Concluding one (Sua vez) sends PATCH closed "done".
import type { Task, Wait } from "@zorel/contracts"
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { useLink } from "./link"
import { usePending } from "./pending"
import { concludeTask, listClosedTasks, listOpenTasks, listRunningWaits } from "./server"
import { isYourTurn } from "./tasks"

type TasksValue = {
  readonly open: ReadonlyArray<Task>
  readonly closed: ReadonlyArray<Task> // newest first
  readonly yourTurn: ReadonlyArray<Task> // open with outcome done
  readonly running: ReadonlyArray<Wait> // the commands left running (spec 063)
  readonly reload: () => void
  readonly conclude: (task: Pick<Task, "id">) => Promise<void>
}

const Ctx = createContext<TasksValue | null>(null)

export function useTasks(): TasksValue {
  const v = useContext(Ctx)
  if (!v) throw new Error("useTasks outside TasksProvider")
  return v
}

// The one count (spec 030 D9): the requests and questions that wait on me, and the tasks in Sua vez.
export const useWaitingCount = (): number => usePending().approvals.length + useTasks().yourTurn.length

export function TasksProvider({ children }: { children: ReactNode }) {
  const { device, live, report } = useLink()
  const [open, setOpen] = useState<ReadonlyArray<Task>>([])
  const [closed, setClosed] = useState<ReadonlyArray<Task>>([])
  const [running, setRunning] = useState<ReadonlyArray<Wait>>([])
  const deviceRef = useRef(device)
  deviceRef.current = device

  const reload = useCallback(() => {
    const d = deviceRef.current
    if (!d) return
    listOpenTasks(d).then(setOpen, report)
    listClosedTasks(d).then(setClosed, report)
    // An older server has no such route: nothing is waited for, and nothing is reported.
    listRunningWaits(d).then(setRunning, () => setRunning([]))
  }, [report])

  useEffect(() => {
    if (!live) return
    reload()
    return live.changes((c) => {
      if (c.list === "tasks") reload()
    })
  }, [live, reload])

  const conclude = useCallback(
    async (task: Pick<Task, "id">) => {
      const d = deviceRef.current
      if (!d) throw new Error("zorel: no device")
      await concludeTask(d, task.id)
      setOpen((all) => all.filter((x) => x.id !== task.id))
      reload()
    },
    [reload]
  )

  const yourTurn = useMemo(() => open.filter(isYourTurn), [open])
  const value = useMemo<TasksValue>(() => ({ open, closed, yourTurn, running, reload, conclude }), [open, closed, yourTurn, running, reload, conclude])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
