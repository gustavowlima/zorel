// The reply being written: its steps as they happen, the text revealed smoothly, and what it does now (a light sweeps
// across it; plainly while it waits), the time only after 5 s, and Stop beside it. Only this row draws per token.
import { ConnectCard } from "./connect-card"
import { LoginRequestCard } from "../../../components/vault/login-request"
import { ApprovalCard } from "../../inbox/approval-card"
import { AskedCard } from "./asked-card"
import { PageCard, isPage } from "./page-card"
import { isConnect, isLoginRequest, isQuestion } from "../../../shell/rules"
import { formatDuration, t } from "@zorel/i18n"
import { IconButton } from "@zorel/ui"
import { SHIMMER } from "./parts"
import { Clock, Rectangle } from "@zorel/icons"
import { useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../../engine"
import { toneOf, useChatCtx } from "../chat-context"
import { Markdown } from "../markdown"
import { agentName, splitModel, providerLabel } from "../model/labels"
import { cutAtQuestions, lastWords, proposalOf, shownText } from "../model/rules"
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

/** The status text by what the reply is doing: amber while it waits for you, muted before anything came, a light sweep while it works. */
const LABEL = { waiting: "text-warning", idle: "text-fg-muted", working: SHIMMER } as const

export function LiveReply({ turnId }: { turnId: string }) {
  const ctx = useChatCtx()
  const navigate = useNavigate()
  const live = ctx.chat.lives.find((l) => l.turnId === turnId)
  const shown = useRevealed(live?.text.length ?? 0)
  const now = useNow(!!live)
  // This turn's cards and receipts, picked once per change of the chat's lists (this row draws per token).
  const mine = useMemo(() => ctx.chat.approvals.filter((a) => a.turnId === turnId), [ctx.chat.approvals, turnId])
  const receipts = useMemo(
    // A question's answer is in its step (shown as a card in the reply), not repeated as a receipt.
    () => ctx.chat.receipts.filter((r) => r.approval.turnId === turnId && r.approval.kind !== "question"),
    [ctx.chat.receipts, turnId]
  )
  if (!live) return null
  const text = shownText(live.text, shown)
  const proposalOut = mine.some((a) => a.id === proposalOf(ctx.chat.approvals)?.id)
  // A Connect card for this turn sits in the reply itself.
  const connect = mine.find(isConnect)
  const login = mine.find(isLoginRequest)
  const page = mine.find(isPage)
  const questions = mine.filter(isQuestion)
  const asking = questions.length > 0
  // With an agent proposal or a Connect card out, its waiting step is the card itself: not repeated as a step or a status.
  const carded = proposalOut || !!connect || !!login || !!page || asking
  // A step a pending card points to waits for the person (a clock, no pulse), even when a reload brought it as "running".
  const pending = new Set(mine.flatMap((a) => (a.stepId ? [a.stepId] : [])))
  const marked = live.steps.map((s) => (pending.has(s.id) && s.status === "running" ? { ...s, status: "waiting" as const } : s))
  // An agent proposal and a question are their own card: their waiting step isn't repeated. A Connect step stays, waiting.
  const steps = marked.filter((s) => !((proposalOut || asking) && s.status === "waiting"))
  const pieces = engine.chats.logic.interleave(text, steps, (s) => live.stepAt[s.id])
  const thought = live.thinking
  const tone = toneOf(ctx.agents, live.agentId)
  const name = agentName(ctx.agents, live.agentId)

  const current = [...steps].reverse().find((s) => s.status === "running" || s.status === "waiting")
  const waiting = mine.length > 0 || current?.status === "waiting"
  const idle = text === "" && steps.length === 0
  const label = waiting
    ? t("approval.waitsFor", { agent: name })
    : current ? current.title
    : thought.now ? t("activity.thinking")
    : idle ? t("activity.waitingFor", { provider: providerLabel(splitModel(live.model)[0]) })
    : t("activity.working")
  // The face shows what it is doing: a step running, the model thinking, or only waiting for the model to answer.
  const elapsed = live.startedAt && now - live.startedAt >= 5000 && !waiting ? formatDuration(now - live.startedAt) : undefined
  // Each reply has its own Stop while several run; alone, the chat's.
  const stopTurn = ctx.chat.lives.length > 1 ? turnId : undefined

  let ordinal = 0
  const column = (
    <>
      {!thought.now && thought.took >= 1000 ? <ThoughtLine took={thought.took} /> : null}
      {pieces.map((piece, n) =>
        piece.kind === "text" ? (
          <Markdown key={`${turnId}-t${ordinal++}`} text={piece.text} bubble />
        ) : (
          // A group is named by its first step, so a question cut in before or after it does not make it a new one (it would lose its open state).
          cutAtQuestions(piece.steps, (s) => s.id).map((part) =>
            part.kind === "asked" ? <AskedCard key={part.asked.id} asked={part.asked} /> : <LiveGroup key={`${turnId}-g-${part.steps[0]!.id}`} groupKey={`${turnId}-g-${part.steps[0]!.id}`} steps={part.steps} />
          )
        )
      )}
      {receipts.map((r) => (
        <ReceiptLine key={r.approval.id} receipt={r} />
      ))}
      {thought.now && !carded && lastWords(thought.text, 240) ? <p className="m-0 line-clamp-2 text-small text-fg-dim">{lastWords(thought.text, 240)}</p> : null}
      {/* The agent's reason says why, in its own voice, when it wrote nothing else first. */}
      {text.trim() === "" && (connect ?? login)?.args.trim() ? <Markdown text={(connect ?? login)!.args} bubble /> : null}
      {questions.map((a) => <ApprovalCard key={a.id} approval={a} face={false} onDecide={ctx.actions.decide} draft={ctx.drafts[a.id]} onDraft={(d) => ctx.actions.draft(a.id, d)} />)}
      {connect ? <ConnectCard approval={connect} onConnect={() => (ctx.actions.decide(connect.id, "approved"), navigate("/settings/connectors"))} onDecline={() => ctx.actions.decide(connect.id, "denied")} /> : null}
      {login ? <LoginRequestCard approval={login} onDecide={(outcome) => ctx.actions.decide(login.id, outcome)} /> : null}
      {page ? <PageCard approval={page} onSave={() => ctx.actions.decide(page.id, "approved")} onIgnore={() => ctx.actions.decide(page.id, "denied")} /> : null}
      {!carded ? (
        <div className="flex min-h-(--control-h-sm) items-center gap-2 text-small" role="status">
          {waiting ? <span className="inline-flex w-4 justify-center"><Clock size={16} className="text-warning" aria-hidden /></span> : null}
          <span className={LABEL[waiting ? "waiting" : idle ? "idle" : "working"]}>{label}</span>
          {elapsed ? <span className="text-fg-dim tabular-nums">· {elapsed}</span> : null}
          <IconButton icon={Rectangle} label={t("composer.stop")} className="ml-0.5 size-(--control-h-xs) min-w-0 text-fg-muted data-[hovered]:bg-control data-[hovered]:text-fg [&_svg]:size-3 [&_svg]:fill-current" onPress={() => ctx.actions.stop(stopTurn)} />
        </div>
      ) : null}
    </>
  )
  return <ReplyFrame who={{ name, agentId: live.agentId, color: tone.color, position: tone.position }} state={waiting || proposalOut ? "waiting" : "working"} column={column} />
}
