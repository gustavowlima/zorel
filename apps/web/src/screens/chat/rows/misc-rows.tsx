// The timeline's smaller rows: the chat's summary of its earlier messages, a memory an agent kept here, the empty chat
// and its loading state, and the notes between messages.
import { t } from "@zorel/i18n"
import { Button, Collapse, EmptyState, Menu } from "@zorel/ui"
import { Brain, Sparkles } from "lucide-react"
import { Loading } from "../../../components/loaded"
import { useChatCtx } from "../chat-context"
import { m } from "../messages"
import { agentName } from "../model/labels"
import { destinations, ownerName } from "../../memory/rules"
import type { Memory } from "../types"

const SUMMARY_KEY = "summary"

/** The chat's summary of its earlier messages: a disclosure, which opens to the text the model sees of them now. */
export function SummaryRow() {
  const ctx = useChatCtx()
  const open = ctx.open.has(SUMMARY_KEY)
  return (
    <div className="chat-summary">
      <Button variant="ghost" size="sm" aria-expanded={open} aria-controls="chat-summary-body" onPress={() => ctx.actions.toggle(SUMMARY_KEY)}>
        <Sparkles size={14} strokeWidth={1.6} aria-hidden />
        {t("chat.summaryTitle")}
      </Button>
      <Collapse open={open}>
        <div id="chat-summary-body" className="chat-summary-body">
          <p className="chat-tone-dim">{t("chat.summaryHint")}</p>
          <p className="chat-tone-secondary">{ctx.record?.summary}</p>
        </div>
      </Collapse>
    </div>
  )
}

const owners = (ctx: ReturnType<typeof useChatCtx>) => ({ agents: ctx.agents, projects: ctx.projects, chats: [] })

/** Whose it is: "about you", "in Tech Leader's notes", "for every agent". */
function scopeLabel(scope: string, ctx: ReturnType<typeof useChatCtx>): string {
  if (scope === "user") return t("memoryChip.aboutYou")
  if (scope.startsWith("agent:")) return t("memoryChip.notesOf", { name: agentName(ctx.agents, scope.slice(6)) })
  return t("memoryChip.everyone")
}

/** A memory an agent kept while it worked, where it was learned: kept at once, so the line says whose it is and offers Undo. */
export function MemoryRow({ memory }: { memory: Memory }) {
  const ctx = useChatCtx()
  const places = destinations(memory.scope, owners(ctx))
  const lead = memory.agentId ? t("memory.chipKept", { name: agentName(ctx.agents, memory.agentId) }) : t("memory.chipLearned")
  return (
    <div className="chat-memory">
      <span className="chat-memory-mark" aria-hidden><Brain size={14} strokeWidth={1.6} /></span>
      <div className="chat-memory-text">
        <span className="chat-memory-meta">{lead.replace(/:\s*$/, "")} · {scopeLabel(memory.scope, ctx)}</span>
        <p>{memory.title.trim() ? memory.title : memory.text}</p>
      </div>
      <div className="chat-memory-actions">
        <Menu
          trigger={<Button variant="ghost" size="sm" isDisabled={places.length === 0}>{t("memory.move")}</Button>}
          items={places.map((scope) => ({ id: scope, label: `${t("memory.moveTo")} ${ownerName(scope, owners(ctx))}` }))}
          onAction={(scope) => ctx.actions.moveMemory(memory.id, scope)}
        />
        <Button variant="ghost" size="sm" onPress={() => ctx.actions.forgetMemory(memory.id)}>{t("memory.undo")}</Button>
      </div>
    </div>
  )
}

/** The empty chat: how to start, and with several agents how to pick who answers. */
export function EmptyRow({ loaded }: { loaded: boolean }) {
  const ctx = useChatCtx()
  if (!loaded) return <Loading />
  return (
    <EmptyState
      scene="chat"
      title={t("chat.empty")}
      hint={(ctx.record?.agentIds.length ?? 0) > 1 ? `${t("chat.emptyHint")} ${t("team.mentionHint")}` : t("chat.emptyHint")}
    />
  )
}
