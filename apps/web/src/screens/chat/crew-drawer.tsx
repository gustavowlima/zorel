// An agent's session in this chat, in a drawer: its face, name and what it does now (working on its current step, waiting
// for you or for another agent, its last reply, or that it hasn't replied); then everything it did here, drawn exactly as
// the timeline draws it; Make lead and Remove at the foot.
import { formatAge, formatDuration, t } from "@zorel/i18n"
import { AgentFace, Button, IconButton, SidePanel } from "@zorel/ui"
import { Close } from "@zorel/icons"
import type { ReactNode } from "react"
import { toneOf, useChatCtx } from "./chat-context"
import { agentName, joinNames } from "./model/labels"
import { crewActivity } from "./model/rules"
import { LiveReply } from "./rows/live-reply"
import { ReplyRow } from "./rows/reply-row"

export function CrewDrawer({ agentId, now, lead, onClose, onLead, onRemove }: { agentId: string; now: number; lead?: ReactNode; onClose: () => void; onLead: () => void; onRemove: () => void }) {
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
    <SidePanel className="bg-canvas" aria-label={agent.name}>
      <header className="flex min-h-(--topbar-h) flex-none items-center gap-2.5 border-b border-border py-1 pr-3 pl-4">
        {lead}
        <AgentFace name={tone.name} color={tone.color} position={tone.position} size={24} />
        <div className="min-w-0 flex-1">
          <h2 className="m-0 truncate text-body leading-body font-semibold">{agent.name}</h2>
          <p className="m-0 truncate text-small leading-small text-fg-muted">{i === 0 ? `${t("team.lead")} · ${line}` : line}</p>
        </div>
        <IconButton icon={Close} label={t("common.close")} onPress={onClose} />
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4">
        {mine.length === 0 && live.length === 0 ? <p className="m-0 text-fg-dim">{t("team.sessionEmpty")}</p> : null}
        {mine.map((n) => <ReplyRow key={ctx.chat.messages[n]!.id} index={n} />)}
        {live.map((l) => <LiveReply key={l.turnId} turnId={l.turnId} />)}
      </div>
      <footer className="flex gap-2 border-t border-border px-4 py-2">
        {i > 0 ? <Button variant="ghost" size="sm" onPress={onLead}>{t("team.makeLead")}</Button> : null}
        {/* A chat always keeps one agent: the last one can't be removed, only swapped for another. */}
        {ids.length > 1 && i >= 0 ? (
          <Button variant="ghost" size="sm" aria-label={t("team.removeMember", { name: agent.name })} onPress={onRemove}>
            <Close size={16} aria-hidden />
            {t("common.remove")}
          </Button>
        ) : null}
      </footer>
    </SidePanel>
  )
}
