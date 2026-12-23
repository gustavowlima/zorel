import { t } from "@zorel/i18n"
import { Button, Dialog, DialogActions, DialogBody, Note, itemEvents, type ContextEntry } from "@zorel/ui"
import { useState } from "react"
import { engine } from "../../engine"
import { refusalMessage } from "./api"
import { m } from "./messages"
import type { AgendaItem } from "./types"

export type OpenMeetingMenu = (item: AgendaItem, at: { x: number; y: number }) => void

export function meetingItemEvents(item: AgendaItem, onPick: (item: AgendaItem) => void, onMenu: OpenMeetingMenu) {
  return itemEvents(() => onPick(item), item.kind === "meeting" && !item.readOnly
    ? (x, y) => onMenu(item, { x, y })
    : undefined)
}

export function meetingActions(item: AgendaItem, google: boolean): ContextEntry[] {
  if (item.kind !== "meeting" || item.readOnly) return []
  return [
    { type: "item", id: "edit", label: t("common.edit") },
    ...(google ? [{ type: "item", id: "delete", label: t("common.delete"), danger: true }] as const : [])
  ]
}

export function DeleteMeetingDialog({ item, onClose, onDone }: {
  item: AgendaItem
  onClose: () => void
  onDone: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const submit = async () => {
    setBusy(true)
    setProblem(undefined)
    try {
      await engine.agenda.deleteMeeting(item.id)
      onDone()
    } catch (error) {
      setProblem(refusalMessage(error) ?? m("deleteFailed"))
      setBusy(false)
    }
  }

  return (
    <Dialog title={m("deleteMeeting")} isOpen size="sm" onClose={() => { if (!busy) onClose() }}>
      <DialogBody>{m(item.recurring ? "deleteOccurrenceBody" : "deleteMeetingBody", { title: item.title })}</DialogBody>
      {problem && <Note tone="danger" className="py-0">{problem}</Note>}
      <DialogActions>
        <Button variant="ghost" onPress={onClose} isDisabled={busy}>{t("common.cancel")}</Button>
        <Button variant="danger" onPress={() => void submit()} isDisabled={busy}>
          {busy ? m("deletingMeeting") : t("common.delete")}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
