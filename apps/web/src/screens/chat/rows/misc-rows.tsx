// The timeline's smaller rows: the chat's summary of its earlier messages, a memory an agent kept here, the empty chat
// and its loading state, and the notes between messages.
import { t } from "@zorel/i18n"
import { Button, Collapse, EmptyState, Menu } from "@zorel/ui"
import { RowCard } from "./parts"
import { Brain, Agent } from "@zorel/icons"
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
    <div className="flex flex-col gap-2">
      <Button variant="ghost" size="sm" aria-expanded={open} aria-controls="chat-summary-body" onPress={() => ctx.actions.toggle(SUMMARY_KEY)}>
        <Agent size={16} aria-hidden />
        {t("chat.summaryTitle")}
      </Button>
      <Collapse open={open}>
        <RowCard id="chat-summary-body" className="flex flex-col gap-1.5 px-5 py-2.5 phone:px-4">
          <p className="m-0 text-fg-dim">{t("chat.summaryHint")}</p>
          <p className="m-0 text-fg-secondary">{ctx.record?.summary}</p>
        </RowCard>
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
    <RowCard className="flex items-center gap-3 px-5 py-2.5 phone:px-4">
      <span className="inline-flex size-7 flex-none items-center justify-center rounded-item bg-accent-soft text-accent" aria-hidden><Brain size={16} /></span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-small text-fg-muted">{lead.replace(/:\s*$/, "")} · {scopeLabel(memory.scope, ctx)}</span>
        <p className="m-0 leading-body text-fg wrap-anywhere">{memory.title.trim() ? memory.title : memory.text}</p>
      </div>
      <div className="flex flex-none items-center gap-1">
        <Menu
          trigger={<Button variant="ghost" size="sm" isDisabled={places.length === 0}>{t("memory.move")}</Button>}
          items={places.map((scope) => ({ id: scope, label: `${t("memory.moveTo")} ${ownerName(scope, owners(ctx))}` }))}
          onAction={(scope) => ctx.actions.moveMemory(memory.id, scope)}
        />
        <Button variant="ghost" size="sm" onPress={() => ctx.actions.forgetMemory(memory.id)}>{t("memory.undo")}</Button>
      </div>
    </RowCard>
  )
}

/** The empty chat: how to start, and with several agents how to pick who answers. */
export function EmptyRow({ loaded }: { loaded: boolean }) {
  const ctx = useChatCtx()
  if (!loaded) return <Loading />
  return (
    <EmptyState
      scene="chat"
      // Beside something else (an artifact, a task) it is a section: the words without the drawing.
      className="[[data-embedded=true]_&_.zr-empty-art]:hidden"
      title={t("chat.empty")}
      hint={(ctx.record?.agentIds.length ?? 0) > 1 ? `${t("chat.emptyHint")} ${t("team.mentionHint")}` : t("chat.emptyHint")}
    />
  )
}
