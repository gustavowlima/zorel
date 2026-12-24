// The menu of a task, the same on its row and its board card: the "..." button, right-click and the menu key.
import { t } from "@zorel/i18n"
import { IconButton, Menu, type ContextEntry } from "@zorel/ui"
import { Check, CommentIcon, More, Play, RotateLeft, type ZIcon } from "@zorel/icons"
import type { MouseEvent } from "react"
import { m } from "./messages"
import type { TaskState } from "./rules"
import type { Task } from "./types"

type TaskAction = "chat" | "start" | "done" | "reopen" | "delete"

export interface TaskMenuProps {
  /** Opens the menu at a point (right-click, the menu key). */
  onMenu: (task: Task, state: TaskState, at: { x: number; y: number }) => void
  /** Runs an entry of `taskEntries`, by its id. */
  onAction: (task: Task, id: string) => void
}

const ICONS: Readonly<Record<string, ZIcon>> = { chat: CommentIcon, start: Play, done: Check, reopen: RotateLeft }
export const taskIcon = (id: string): ZIcon | undefined => ICONS[id]

/** A planned task: waiting, with no chat of its own yet. */
export const canStart = (task: Task, state: TaskState): boolean => state === "queued" && task.taskChatId === null

/** What can be done with a task in its state; Delete is always last, apart. */
export function taskEntries(task: Task, state: TaskState): ContextEntry[] {
  const item = (id: TaskAction, label: string): ContextEntry => ({ type: "item", id, label })
  return [
    item("chat", m("openChat")),
    ...(canStart(task, state) ? [item("start", t("tasks.begin"))] : []),
    task.closed === null ? item("done", t("tasks.markDone")) : item("reopen", m("reopen")),
    { type: "separator" },
    { type: "item", id: "delete", label: t("common.delete"), danger: true }
  ]
}

/** Right-click anywhere on a row or card. Its main button answers first (`itemEvents`, which also has the menu key). */
export const menuAnywhere = (open: (x: number, y: number) => void) => (event: MouseEvent) => {
  if (event.defaultPrevented) return
  event.preventDefault()
  open(event.clientX, event.clientY)
}

export function TaskMore({ task, state, onAction }: { task: Task; state: TaskState; onAction: TaskMenuProps["onAction"] }) {
  return (
    <Menu
      trigger={<IconButton icon={More} size="xs" label={t("nav.moreFor", { name: task.title })} />}
      items={taskEntries(task, state)}
      iconOf={taskIcon}
      onAction={(id) => onAction(task, id)}
    />
  )
}
