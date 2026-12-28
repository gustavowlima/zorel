// The live state of the task a drawer shows (needs you, working, your turn...), read the way the Tasks screen reads it.
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { useLive } from "../tasks/data"
import { stateOf, type TaskState } from "../tasks/rules"

/** The state of the hand-off whose own chat is `chatId`; undefined while unknown (the tasks not read yet, or no task for this chat). */
export function useTaskState(chatId: string): TaskState | undefined {
  const tasks = useResource(async () => [...(await engine.tasks.open()), ...(await engine.tasks.closed())], ["tasks"]).state
  const live = useLive()
  if (tasks.kind !== "ready") return undefined
  const task = tasks.data.find((x) => x.taskChatId === chatId)
  return task ? stateOf(task, live.approvals, live.statuses, live.running) : undefined
}
