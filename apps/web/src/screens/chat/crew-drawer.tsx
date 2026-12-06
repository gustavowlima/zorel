// An agent's session in this chat, in a drawer: its face, name and what it does now (working on its current step, waiting
// for you or for another agent, its last reply, or that it hasn't replied); then everything it did here, drawn exactly as
// the timeline draws it; Make lead and Remove at the foot.
import { formatAge, formatDuration, t } from "@zorel/i18n"
import { AgentFace, Button, IconButton } from "@zorel/ui"
import { X } from "lucide-react"
import { toneOf, useChatCtx } from "./chat-context"
import { agentName, joinNames } from "./model/labels"
import { crewActivity } from "./model/rules"
import { LiveReply } from "./rows/live-reply"
import { ReplyRow } from "./rows/reply-row"

export function CrewDrawer({ agentId, now, onClose, onLead, onRemove }: { agentId: string; now: number; onClose: () => void; onLead: () => void; onRemove: () => void }) {
  const ctx = useChatCtx()
  const agent = ctx.agents.find((a) => a.id === agentId)
  if (!agent) return null
  const ids = ctx.record?.agentIds ?? []
  const i = ids.indexOf(agentId)
  const tone = toneOf(ctx.agents, agentId)
  const doing = crewActivity(agentId, ctx.chat)
  const line = {
    working: () => {
      const what = doing.doing ?? t("activity.working")
      return doing.since && now - doing.since >= 5000 ? `${what} · ${formatDuration(now - doing.since)}` : what
    },
    needsYou: () => t("status.waiting", { agent: agent.name }),
    waitsFor: () => t("status.waitsFor", { agent: agent.name, other: joinNames((doing.on ?? []).map((id) => agentName(ctx.agents, id))) }),
    replied: () => t("team.lastReply", { age: formatAge(doing.at ?? 0, now) }),
    never: () => t("team.noReplies")
  }[doing.kind]()
  const mine = ctx.chat.messages.flatMap((m, n) => (m.role === "assistant" && m.agentId === agentId ? [n] : []))
  const live = ctx.chat.lives.filter((l) => l.agentId === agentId)
  return (
    <aside className="chat-drawer chat-slide" aria-label={agent.name}>
      <header>
        <AgentFace name={tone.name} color={tone.color} position={tone.position} size={36} />
        <div>
          <h2>{agent.name}</h2>
          <p className="chat-small chat-tone-muted">{i === 0 ? `${t("team.lead")} · ${line}` : line}</p>
        </div>
        <IconButton icon={X} label={t("common.close")} onPress={onClose} />
      </header>
      <div className="chat-drawer-body">
        {mine.length === 0 && live.length === 0 ? <p className="chat-tone-dim">{t("team.sessionEmpty")}</p> : null}
        {mine.map((n) => <ReplyRow key={ctx.chat.messages[n]!.id} index={n} />)}
        {live.map((l) => <LiveReply key={l.turnId} turnId={l.turnId} />)}
      </div>
      <footer>
        {i > 0 ? <Button variant="ghost" size="sm" onPress={onLead}>{t("team.makeLead")}</Button> : null}
        {/* A chat always keeps one agent: the last one can't be removed, only swapped for another. */}
        {ids.length > 1 && i >= 0 ? (
          <Button variant="ghost" size="sm" aria-label={t("team.removeMember", { name: agent.name })} onPress={onRemove}>
            <X size={14} strokeWidth={1.6} aria-hidden />
            {t("common.remove")}
          </Button>
        ) : null}
      </footer>
    </aside>
  )
}
