// A task handed to a teammate, as one quiet line in the chat it left from: its name and who has it. It opens the task beside the chat.
import { t } from "@zorel/i18n"
import { CommentIcon } from "@zorel/icons"
import { cx } from "@zorel/ui"
import { useChatCtx } from "../chat-context"
import { agentName, chatTitle, taskName } from "../model/labels"
import { BARE } from "./parts"

export function HandOffRow({ id }: { id: string }) {
  const ctx = useChatCtx()
  const task = ctx.chats.find((c) => c.id === id)
  if (!task) return null
  const name = taskName(chatTitle(task))
  return (
    <button type="button" className={cx(BARE, "relative flex min-h-(--control-h-xs) w-fit max-w-full items-center gap-2 rounded-control pr-2.5 pl-5.5 ml-3.5 text-small text-fg-secondary hover:bg-hover", "before:absolute before:-top-2.5 before:left-1.5 before:h-[calc(50%+var(--spacing)*2.5)] before:w-2.5 before:rounded-bl-item before:border-b before:border-l before:border-border before:content-['']")} aria-label={t("task.openNamed", { title: name })} onClick={() => ctx.actions.openTask(id)}>
      <CommentIcon size={16} className="flex-none text-fg-muted" aria-hidden />
      <span className="min-w-0 truncate">{name}</span>
      <span className="flex-none text-fg-dim">{t("task.handedTo", { name: agentName(ctx.agents, task.agentIds[0]) })}</span>
    </button>
  )
}
