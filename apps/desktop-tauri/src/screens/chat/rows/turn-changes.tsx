// The files a turn changed: how many and how much (+added −removed), View, and Undo (confirmed) or "Undone".
import { t } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { File } from "lucide-react"
import { useChatCtx } from "../chat-context"
import type { Message } from "../types"

export function TurnChanges({ message }: { message: Message }) {
  const ctx = useChatCtx()
  const turn = message.turnId
  if (!turn || message.changes.length === 0) return null
  const added = message.changes.reduce((sum, c) => sum + c.added, 0)
  const removed = message.changes.reduce((sum, c) => sum + c.removed, 0)
  const error = ctx.undoErrors[turn]
  return (
    <div className="chat-changes">
      <div className="chat-changes-row">
        <File size={13} strokeWidth={1.6} className="chat-tone-muted" aria-hidden />
        <span className="chat-tone-secondary">{t("workspace.filesChanged", { count: message.changes.length })}</span>
        <span className="chat-tone-success">+{added}</span>
        <span className="chat-tone-danger">−{removed}</span>
        {message.revertedAt !== null ? (
          <span className="chat-tone-muted">· {t("workspace.undone")}</span>
        ) : (
          <>
            <Button variant="ghost" size="sm" onPress={() => ctx.actions.viewChanges(turn)}>{t("workspace.viewDiff")}</Button>
            <Button variant="ghost" size="sm" onPress={() => ctx.actions.askUndo(turn)}>{t("workspace.undo")}</Button>
          </>
        )}
      </div>
      {error ? <p className="chat-tone-danger" role="alert">{error}</p> : null}
    </div>
  )
}
