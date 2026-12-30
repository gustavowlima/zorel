// The files a turn changed: how many and how much (+added −removed), View, and Undo (confirmed) or "Undone".
import { t } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { FileIcon } from "@zorel/icons"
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
    <div className="flex flex-col gap-1.5">
      <div className="inline-flex flex-wrap items-center gap-2 self-start rounded-card border border-border px-3 py-0.5">
        <FileIcon size={16} className="text-fg-muted phone:hidden" aria-hidden />
        <span className="text-fg-secondary">{t("workspace.filesChanged", { count: message.changes.length })}</span>
        <span className="text-success">+{added}</span>
        <span className="text-danger">−{removed}</span>
        {message.revertedAt !== null ? (
          <span className="text-fg-muted">· {t("workspace.undone")}</span>
        ) : (
          <span className="inline-flex gap-2 phone:gap-0">
            <Button variant="ghost" size="sm" className="touch:h-11" onPress={() => ctx.actions.viewChanges(turn)}>{t("workspace.viewDiff")}</Button>
            <Button variant="ghost" size="sm" className="touch:h-11" onPress={() => ctx.actions.askUndo(turn)}>{t("workspace.undo")}</Button>
          </span>
        )}
      </div>
      {error ? <p className="text-danger" role="alert">{error}</p> : null}
    </div>
  )
}
