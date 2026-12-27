// What a routine's controls do, shared by the agenda, the week's sheet and its menu: Run now, on/off with an Undo toast
// after a pause, delete with its confirm, and where Edit / chat / agent lead.
import { Button, Dialog, Menu } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { More } from "@zorel/icons"
import { useCallback, useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import type { Routine } from "./data"
import { hookOf } from "./routine-text"
import { Toast } from "../toast"

/** How long the pause toast stays. */
const TOAST_MS = 8_000

export function useRoutineActions(reload: () => void) {
  const [error, setError] = useState<string | null>(null)
  const [undo, setUndo] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const toggle = useCallback(
    async (id: string, on: boolean) => {
      clearTimeout(timer.current)
      setUndo(on ? null : id)
      if (!on) timer.current = setTimeout(() => setUndo(null), TOAST_MS)
      try {
        await engine.routines.update(id, { enabled: on })
      } catch (e) {
        console.error("switching a routine failed", e)
        setError(t("routines.saveFailed"))
      }
      reload()
    },
    [reload]
  )
  const run = useCallback(
    async (id: string) => {
      setError(null)
      try {
        await engine.routines.run(id)
      } catch {
        setError(t("routines.runFailed"))
      }
      reload()
    },
    [reload]
  )
  const remove = useCallback(
    async (id: string) => {
      try {
        await engine.routines.remove(id)
      } catch (e) {
        console.error("deleting a routine failed", e)
        setError(t("routines.deleteFailed"))
      }
      reload()
    },
    [reload]
  )
  return { error, undo, toggle, run, remove, dismissUndo: () => setUndo(null) }
}

export function PauseToast({ id, onUndo }: { id: string; onUndo: (id: string) => void }) {
  return (
    <Toast className="fixed inset-x-0 bottom-[calc(1.5rem+var(--safe-b))] mx-auto w-max max-w-9/10 gap-3 py-2 pr-3 pl-4">
      <span>{t("routines.toast.paused")}</span>
      <Button variant="secondary" size="sm" onPress={() => onUndo(id)}>{t("routines.toast.undo")}</Button>
    </Toast>
  )
}

export function DeleteDialog({ routine, onClose, onDelete }: { routine: Routine | null; onClose: () => void; onDelete: (id: string) => void }) {
  return (
    <Dialog title={t("routines.deleteTitle", { name: routine?.name ?? "" })} isOpen={routine !== null} onClose={onClose}>
      <p className="text-fg-muted">{t("routines.deleteBody")}</p>
      <div className="flex justify-end gap-2">
        <Button onPress={onClose}>{t("common.cancel")}</Button>
        <Button variant="danger" onPress={() => { if (routine) onDelete(routine.id); onClose() }}>{t("common.delete")}</Button>
      </div>
    </Dialog>
  )
}

/** A routine's ⋯ menu: Run now, its steps, its chat, its history, its agent (when given), its call address, Delete. */
export function RoutineMenu({ routine, agent, base, onRun, onHistory, onDelete }: { routine: Routine; agent?: string; base: string; onRun: () => void; onHistory: () => void; onDelete: () => void }) {
  const go = useNavigate()
  const items = [
    { id: "run", label: t("routines.runNow") },
    { id: "edit", label: t("flows.edit") },
    { id: "chat", label: t("routines.openChat") },
    { id: "history", label: t("routines.history") },
    ...(agent ? [{ id: "agent", label: t("routines.openAgent", { name: agent }) }] : []),
    ...(routine.token ? [{ id: "hook", label: t("routines.copyHook") }] : []),
    { id: "delete", label: t("common.delete"), danger: true }
  ]
  const act: Record<string, () => void> = {
    run: onRun,
    edit: () => go(`/routines/${routine.id}`),
    chat: () => go(`/chat/${routine.chatId}`),
    history: onHistory,
    agent: () => go(`/agents/${routine.agentId}`),
    hook: () => void navigator.clipboard.writeText(hookOf(base, routine.token ?? "")).catch((e) => console.error("copy failed", e)),
    delete: onDelete
  }
  return (
    <Menu
      trigger={<Button variant="ghost" size="sm" className="zr-icon-button" aria-label={t("routines.actions", { name: routine.name })}><More size={16} aria-hidden /></Button>}
      items={items}
      onAction={(id) => act[id]?.()}
    />
  )
}
