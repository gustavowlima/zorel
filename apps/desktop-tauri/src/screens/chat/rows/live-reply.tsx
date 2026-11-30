// The reply being written: its steps as they happen, the text revealed smoothly, and what it does now (a light sweeps
// across it; plainly while it waits), the time only after 5 s, and Stop beside it. Only this row draws per token.
import { formatDuration, t } from "@zorel/i18n"
import { Button, Spinner } from "@zorel/ui"
import { Clock, Square } from "lucide-react"
import { useEffect, useState } from "react"
import { engine } from "../../../engine"
import { toneOf, useChatCtx } from "../chat-context"
import { Markdown } from "../markdown"
import { agentName, splitModel, providerLabel } from "../model/labels"
import { lastWords, proposalOf, shownText } from "../model/rules"
import { useRevealed } from "../use-revealed"
import { ReplyFrame } from "./reply-frame"
import { ReceiptLine } from "./receipt"
import { LiveGroup, ThoughtLine } from "./steps"

/** A clock that moves once a second while a turn runs (the elapsed time), and not at all otherwise. */
function useNow(running: boolean): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!running) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [running])
  return now
}

export function LiveReply({ turnId }: { turnId: string }) {
  const ctx = useChatCtx()
  const live = ctx.chat.lives.find((l) => l.turnId === turnId)
  const shown = useRevealed(live?.text.length ?? 0)
  const now = useNow(!!live)
  if (!live) return null
  const text = shownText(live.text, shown)
  const proposalOut = ctx.builder && !!proposalOf(ctx.chat.approvals)
  // With the Builder's proposal out, its waiting step is the card itself: not repeated as a step or a status.
  const steps = live.steps.filter((s) => !(proposalOut && s.status === "waiting"))
  const pieces = engine.chats.logic.interleave(text, steps, (s) => live.stepAt[s.id])
  const receipts = ctx.chat.receipts.filter((r) => r.approval.turnId === turnId)
  const thought = live.thinking
  const tone = toneOf(ctx.agents, live.agentId)
  const name = agentName(ctx.agents, live.agentId)

  const current = [...steps].reverse().find((s) => s.status === "running" || s.status === "waiting")
  const waiting = ctx.chat.approvals.some((a) => a.turnId === turnId) || current?.status === "waiting"
  const idle = text === "" && steps.length === 0
  const question = current?.tool?.endsWith("zorel_ask_user")
  const label = waiting
    ? question ? t("status.asking", { agent: name }) : t("approval.waitsFor", { agent: name })
    : current ? current.title
    : thought.now ? t("activity.thinking")
    : idle ? t("activity.waitingFor", { provider: providerLabel(splitModel(live.model)[0]) })
    : t("activity.working")
  const elapsed = live.startedAt && now - live.startedAt >= 5000 && !waiting ? formatDuration(now - live.startedAt) : undefined
  // Each reply has its own Stop while several run; alone, the chat's.
  const stopTurn = ctx.chat.lives.length > 1 ? turnId : undefined

  let ordinal = 0
  const column = (
    <>
      {!thought.now && thought.took >= 1000 ? <ThoughtLine took={thought.took} /> : null}
      {pieces.map((piece, n) =>
        piece.kind === "text" ? <Markdown key={`${turnId}-t${ordinal++}`} text={piece.text} /> : <LiveGroup key={`${turnId}-g${n}`} groupKey={`${turnId}-g${n}`} steps={piece.steps} />
      )}
      {receipts.map((r) => (
        <ReceiptLine key={r.approval.id} receipt={r} />
      ))}
      {thought.now && !proposalOut && lastWords(thought.text, 240) ? <p className="chat-thinking">{lastWords(thought.text, 240)}</p> : null}
      {!proposalOut ? (
        <div className="chat-status" role="status">
          <span className="chat-status-mark">{waiting ? <Clock size={13} strokeWidth={1.6} className="chat-tone-warning" aria-hidden /> : <Spinner label={t("activity.working")} />}</span>
          <span className={waiting ? "chat-tone-warning" : idle ? "chat-tone-muted" : "chat-shimmer"}>{label}</span>
          {elapsed ? <span className="chat-tone-dim chat-tabular">· {elapsed}</span> : null}
          <Button size="sm" variant="secondary" onPress={() => ctx.actions.stop(stopTurn)}>
            <Square size={12} strokeWidth={1.6} aria-hidden />
            {t("composer.stop")}
          </Button>
        </div>
      ) : null}
    </>
  )
  return <ReplyFrame who={{ name, color: tone.color, position: tone.position }} state={waiting || proposalOut ? "waiting" : "working"} column={column} />
}
