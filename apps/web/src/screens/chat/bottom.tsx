// What waits above the box (chat.rs `bottom`): the notice that every route hit its limit and the chat goes on by itself, the
// teammates an agent waits on (with their task), (the queue, Send now, Stop and the box are the composer's).
import { formatTime, t } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { Clock } from "@zorel/icons"
import { useShell } from "../../shell/store"
import { useChatCtx } from "./chat-context"
import { waitLabel } from "./model/labels"
import { TONE } from "./ui"

const NOTICE = "flex items-center gap-3 rounded-card border border-border px-3 py-2 text-fg-secondary"
const NOTICE_TEXT = "m-0 min-w-0 flex-1"

/** Every route hit its usage limit: the chat goes on by itself at the reset, until you cancel or write. */
export function ResumeNotice({ at, onCancel }: { at: number; onCancel: () => void }) {
  return (
    <div className={NOTICE}>
      <Clock size={16} className={TONE.warning} aria-hidden />
      <p className={NOTICE_TEXT}>{t("chat.resumesAt", { time: formatTime(at) })}</p>
      <Button variant="ghost" size="sm" onPress={onCancel}>{t("common.cancel")}</Button>
    </div>
  )
}

/** The teammates an agent here waits on: a line each, and the task it gave, opened beside the chat. Not a task that waits for the person: its request is in the conversation. */
export function Waits() {
  const ctx = useChatCtx()
  const { approvals } = useShell()
  const waits = (ctx.chat.status?.waits ?? []).filter((wait) => !approvals.some((a) => a.chatId === wait.taskChatId))
  return (
    <>
      {waits.map((wait) => (
        <div key={wait.agentId} className={NOTICE}>
          <Clock size={16} className={TONE.muted} aria-hidden />
          <p className={NOTICE_TEXT}>{waitLabel(wait, ctx.agents)}</p>
          {wait.taskChatId ? <Button variant="ghost" size="sm" onPress={() => ctx.actions.openTask(wait.taskChatId!)}>{t("status.openTask")}</Button> : null}
        </div>
      ))}
    </>
  )
}
