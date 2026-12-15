// The two confirmations of the history (history.rs): going back to one of your messages ("Edit from here") and undoing a
// turn's file changes. Each says what it does, and a refusal says why (a conflict lists the files).
import { t } from "@zorel/i18n"
import { Button, Dialog, Switch } from "@zorel/ui"
import { useState } from "react"
import { engine } from "../../engine"
import { TONE } from "./ui"

const rewindFailure = (error: unknown): string => {
  const files = engine.chats.conflictFiles(error)
  return files ? t("workspace.undoConflict", { files: files.join(", ") }) : t("chat.rewindFailed")
}

/** "Edit from here": this message and everything after leave the conversation and the message comes back to the box; when later turns changed files, a switch also takes those changes back (on by default). */
export function RewindDialog({ chatId, messageId, hasChanges, onDone, onClose }: { chatId: string; messageId: string; hasChanges: boolean; onDone: (text: string) => void; onClose: () => void }) {
  const [files, setFiles] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const rewind = () => {
    setBusy(true)
    engine.chats.rewind(chatId, messageId, hasChanges && files).then(
      ({ text }) => onDone(text),
      (failure: unknown) => {
        console.error("rewind", failure)
        setError(rewindFailure(failure))
        setBusy(false)
      }
    )
  }
  return (
    <Dialog title={t("chat.rewindTitle")} isOpen onClose={onClose} size="md">
      <p className="zr-dialog-body">{t("chat.rewindBody")}</p>
      {hasChanges ? <Switch isSelected={files} onChange={setFiles}>{t("chat.rewindFiles")}</Switch> : null}
      {error ? <p className={TONE.danger} role="alert">{error}</p> : null}
      <div className="zr-dialog-actions">
        <Button variant="ghost" onPress={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" isDisabled={busy} onPress={rewind}>{t("chat.rewindAction")}</Button>
      </div>
    </Dialog>
  )
}

/** Undo a turn's file changes, after a confirmation. */
export function UndoDialog({ onConfirm, onClose }: { onConfirm: () => void; onClose: () => void }) {
  return (
    <Dialog title={t("workspace.undoTitle")} isOpen onClose={onClose} size="md">
      <p className="zr-dialog-body">{t("workspace.undoBody")}</p>
      <div className="zr-dialog-actions">
        <Button variant="ghost" onPress={onClose}>{t("common.cancel")}</Button>
        <Button variant="danger" onPress={() => (onClose(), onConfirm())}>{t("workspace.undo")}</Button>
      </div>
    </Dialog>
  )
}
