// A task handed to a teammate, as one quiet line in the chat it left from: its name and who has it. It opens the task beside the chat.
import { t } from "@zorel/i18n"
import { MessageSquare } from "lucide-react"
import { useChatCtx } from "../chat-context"
import { agentName, chatTitle, taskName } from "../model/labels"

export function HandOffRow({ id }: { id: string }) {
  const ctx = useChatCtx()
  const task = ctx.chats.find((c) => c.id === id)
  if (!task) return null
  const name = taskName(chatTitle(task))
  return (
    <button type="button" className="chat-handoff" aria-label={t("task.openNamed", { title: name })} onClick={() => ctx.actions.openTask(id)}>
      <MessageSquare size={14} strokeWidth={1.6} aria-hidden />
      <span className="chat-handoff-name">{name}</span>
      <span className="chat-handoff-who">{t("task.handedTo", { name: agentName(ctx.agents, task.agentIds[0]) })}</span>
    </button>
  )
}
