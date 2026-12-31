// The files a turn changed: how many and how much (+added −removed), View, and Undo (confirmed) or "Undone".
import { t } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { FileIcon } from "@zorel/icons"
import { useChatCtx } from "../chat-context"
import type { Message } from "../types"
import { FRAME_LINE } from "./parts"

export function TurnChanges({ message }: { message: Message }) {
  const ctx = useChatCtx()
  const turn = message.turnId
  if (!turn || message.changes.length === 0) return null
  const added = message.changes.reduce((sum, c) => sum + c.added, 0)
  const removed = message.changes.reduce((sum, c) => sum + c.removed, 0)
  const error = ctx.undoErrors[turn]
  return (
    <div className="flex flex-col">
      <div className={FRAME_LINE}>
        <FileIcon size={16} className="flex-none text-fg-muted phone:hidden" aria-hidden />
        <span className="flex min-w-0 flex-1 gap-2">
          <span className="truncate font-medium text-fg">{t("workspace.filesChanged", { count: message.changes.length })}</span>
          <span className="flex-none tabular-nums"><span className="text-success">+{added}</span> <span className="text-danger">−{removed}</span></span>
          {message.revertedAt !== null ? <span className="flex-none text-fg-muted">{t("workspace.undone")}</span> : null}
        </span>
        {message.revertedAt === null ? (
          <span className="flex flex-none">
            <Button variant="ghost" size="sm" className="touch:h-11 phone:px-2" onPress={() => ctx.actions.askUndo(turn)}>{t("workspace.undo")}</Button>
            <Button variant="ghost" size="sm" className="text-fg touch:h-11 phone:px-2" onPress={() => ctx.actions.viewChanges(turn)}>{t("workspace.viewDiff")}</Button>
          </span>
        ) : null}
      </div>
      {error ? <p className="m-0 px-5 pb-2.5 text-danger phone:px-4" role="alert">{error}</p> : null}
    </div>
  )
}
