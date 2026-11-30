// The trace's entry points in the timeline (spec 035): the chip under a reply (its steps or its round's, how it ended), the
// quiet line of a pass, and the card where agents stopped handing work on (Continue).
import { formatDuration, formatTime, t } from "@zorel/i18n"
import { AgentFace, Button } from "@zorel/ui"
import { ChevronRight, Pause } from "lucide-react"
import { toneOf, useChatCtx } from "../chat-context"
import { agentName, handleOf, joinNames } from "../model/labels"
import { personName } from "../people"
import { chip as chipOf, continueText, continuedAfter, isStop, waitingNames } from "../model/rules"
import type { Message } from "../types"

/** Under a reply: its steps (or its round's) and how long; a dot says live, failed or stopped. A press opens the trace of the reply's turn. */
export function TraceChip({ index }: { index: number }) {
  const ctx = useChatCtx()
  const { messages } = ctx.chat
  const message = messages[index]
  const turn = message?.turnId
  if (!message || !turn) return null
  const chip = chipOf(messages, index)
  // Live while the chat works and no one wrote after this reply (its round is still going).
  const live = ctx.busy && !messages.slice(index + 1).some((m) => m.role === "user")
  let label = chip.steps > 0 ? t("chat.trace.chipSteps", { count: chip.steps }) : t("chat.trace.chipCalls", { count: chip.replies })
  if (chip.agents > 1) label = `${t("chat.trace.chipAgents", { count: chip.agents })} · ${label}`
  if (chip.ending === "stopped") label = `${t("chat.trace.stopped")} · ${label}`
  const failed = chip.ending === "failed" && !live
  const fact = failed ? { text: t("chat.trace.chipErrors", { count: Math.max(1, chip.errors) }), tone: "danger" } : chip.spanMs !== undefined && chip.spanMs >= 1000 ? { text: formatDuration(chip.spanMs), tone: "dim" } : undefined
  return (
    <div>
      <button type="button" className="chat-chip" data-ending={chip.ending} aria-label={fact ? `${label}, ${fact.text}` : label} onClick={() => ctx.actions.openTrace(turn)}>
        {live ? <span className="chat-dot chat-dot-accent" aria-hidden /> : failed ? <span className="chat-dot chat-dot-danger" aria-hidden /> : null}
        <strong>{label}</strong>
        {fact ? <span className={`chat-tone-${fact.tone}`}>{fact.text}</span> : null}
        <ChevronRight size={13} strokeWidth={1.6} aria-hidden />
      </button>
    </div>
  )
}

/** A pass: no bubble and no chip, only "{Name} had nothing to add" by the agent's face. */
export function PassLine({ message }: { message: Message }) {
  const ctx = useChatCtx()
  const tone = toneOf(ctx.agents, message.agentId)
  return (
    <div className="chat-pass">
      <AgentFace color={tone.color} position={tone.position} size={20} />
      {t("chat.trace.passed", { name: agentName(ctx.agents, message.agentId) })}
    </div>
  )
}

/** Where agents stopped handing work on: the reason, who waits (members only), and Continue, which sends "@a @b go on"; done once a person wrote after it. */
export function ContinueCard({ index, reason }: { index: number; reason: string }) {
  const ctx = useChatCtx()
  const note = ctx.chat.notes[index]
  if (!note || !isStop(note)) return null
  const members = ctx.record?.agentIds ?? []
  const waiting = waitingNames(note.to, members, ctx.agents)
  const next = continuedAfter(ctx.chat.messages, note.at)
  const state = ctx.sending[index]
  // On a team server it says who wrote it.
  const who = next?.authorPersonId && ctx.people.length > 0 ? personName(ctx.people, next.authorPersonId) : undefined
  const done = next ? (who ? t("chat.trace.continuedBy", { name: who, time: formatTime(next.at) }) : t("chat.trace.continued", { time: formatTime(next.at) })) : undefined
  const second = done ?? (waiting.length > 0 ? t("chat.trace.waitingOn", { names: joinNames(waiting) }) : undefined)
  const handles = note.to.filter((id) => members.includes(id)).flatMap((id) => ctx.agents.filter((a) => a.id === id).map((a) => handleOf(a.name)))
  const sending = state === "sending"
  return (
    <div className="chat-continue">
      <span className="chat-continue-mark"><Pause size={13} strokeWidth={1.6} aria-hidden /></span>
      <div className="chat-continue-text">
        <p>{reason}</p>
        {second ? <p className="chat-small chat-tone-muted">{second}</p> : null}
        {state === "failed" ? <p className="chat-small chat-tone-danger" role="alert">{t("chat.trace.sendFailed")}</p> : null}
      </div>
      {!next && waiting.length > 0 ? (
        <Button size="sm" isDisabled={sending} onPress={() => ctx.actions.continueChain(index, continueText(handles, t("chat.trace.goOn")))}>
          {sending ? t("chat.trace.sending") : state === "failed" ? t("common.retry") : t("chat.trace.continue")}
        </Button>
      ) : null}
    </div>
  )
}
