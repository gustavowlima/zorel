// The timeline's smaller rows: the chat's summary of its earlier messages, a memory an agent kept here, the empty chat
// and its loading state, and the notes between messages.
import { t } from "@zorel/i18n"
import { Button, Collapse, cx, EmptyState } from "@zorel/ui"
import { useState } from "react"
import { BARE, RowCard } from "./parts"
import { Brain, Agent } from "@zorel/icons"
import { Loading } from "../../../components/loaded"
import { useChatCtx } from "../chat-context"
import { m } from "../messages"
import { agentName } from "../model/labels"
import { FactDialog } from "../../memory/fact-dialog"
import { ownerName, whoSees } from "../../memory/rules"
import type { Owners } from "../../memory/types"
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

/** A text action of a quiet line. */
const QUIET = "relative flex-none text-fg-muted underline decoration-border underline-offset-3 hover:text-fg touch:after:absolute touch:after:-inset-3"

/** Where it was kept, which says whose it is: about the person, an agent's notes, a project's memory. */
function keptIn(scope: string, owners: Owners): string {
  if (scope === "user") return m("keptYou")
  return scope.startsWith("agent:") ? m("keptAgent", { name: agentName(owners.agents, scope.slice("agent:".length)) }) : m("keptProject", { name: ownerName(scope, owners) })
}

/** A memory an agent kept while it worked, under the reply where it was learned: a quiet line, not a card, with Undo; its words open it whole. */
export function MemoryRow({ memory }: { memory: Memory }) {
  const ctx = useChatCtx()
  const [open, setOpen] = useState(false)
  const owners: Owners = { agents: ctx.agents, projects: ctx.projects, chats: [] }
  return (
    <div className="flex items-start gap-2 text-small leading-5 text-fg-muted" title={whoSees(memory.scope, owners)}>
      <Brain size={14} className="mt-0.75 flex-none" aria-hidden />
      <button type="button" aria-haspopup="dialog" className={cx(BARE, "group/memory line-clamp-2 min-w-0 text-left wrap-anywhere")} onClick={() => setOpen(true)}>
        {keptIn(memory.scope, owners)}: <span className="text-fg-secondary group-hover/memory:text-fg">{memory.title.trim() ? memory.title : memory.text}</span>
      </button>
      <button type="button" className={cx(BARE, QUIET)} onClick={() => ctx.actions.forgetMemory(memory.id)}>{t("memory.undo")}</button>
      {open && <FactDialog fact={memory} memories={ctx.memories} owners={owners} onClose={() => setOpen(false)} />}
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
      // Beside something else (an artifact, a task) it is a section: the words without the drawing.
      className="[[data-embedded=true]_&_.zr-empty-art]:hidden"
      title={t("chat.empty")}
      hint={(ctx.record?.agentIds.length ?? 0) > 1 ? `${t("chat.emptyHint")} ${t("team.mentionHint")}` : t("chat.emptyHint")}
    />
  )
}
