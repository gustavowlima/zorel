// The reply being written: its steps as they happen, the text revealed smoothly, and what it does now (a light sweeps
// across it; plainly while it waits), the time only after 5 s, and Stop beside it. Only this row draws per token.
import { proposalOf } from "@zorel/client"
import { ConnectCard } from "./connect-card"
import { LoginRequestCard } from "../../../components/vault/login-request"
import { AskedCard } from "./asked-card"
import { PageCard, isPage } from "./page-card"
import { ProposalRow } from "./proposal-row"
import { paths } from "../../../shell/navigation"
import { isConnect, isLoginRequest, isQuestion } from "../../../shell/rules"
import { formatDuration, t } from "@zorel/i18n"
import { IconButton } from "@zorel/ui"
import { SHIMMER } from "./parts"
import { Clock, Pause, Rectangle } from "@zorel/icons"
import { Fragment, useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../../engine"
import { toneOf, useChatCtx } from "../chat-context"
import { Markdown } from "../markdown"
import { agentName, splitModel, providerLabel } from "../model/labels"
import { cutAtAnswers, lastWords, placeReceipts, shownText } from "../model/rules"
import { useRevealed } from "../use-revealed"
import { ReplyFrame } from "./reply-frame"
import { DecidedCard, isYesNo, RequestCard } from "./request-card"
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
  // A question, or a yes or no: its card is the step that waits.
  const requests = mine.filter((a) => isQuestion(a) || (isYesNo(a) && a !== page && a.id !== proposalOf(ctx.chat.approvals)?.id))
  const asking = requests.length > 0
  // With an agent proposal or a Connect card out, its waiting step is the card itself: not repeated as a step or a status.
  const onCard = proposalOut || !!connect || !!login || !!page || asking
  // A step a pending card points to waits for the person (a clock, no pulse), even when a reload brought it as "running".
  const pending = new Set(mine.flatMap((a) => (a.stepId ? [a.stepId] : [])))
  const marked = live.steps.map((s) => (pending.has(s.id) && s.status === "running" ? { ...s, status: "waiting" as const } : s))
  // An agent proposal, a question and a request are their own card: their waiting step isn't repeated (an engine's own names no
  // step: it is found by its command). A Connect step stays, waiting.
  const carded = placeReceipts(requests.map((approval) => ({ approval, outcome: "expired" as const })), marked.filter((s) => s.status === "running" || s.status === "waiting")).on
  const steps = marked.filter((s) => !carded.has(s) && !((proposalOut || asking) && s.status === "waiting"))
  const pieces = engine.chats.logic.interleave(text, steps, (s) => live.stepAt[s.id])
  const placed = placeReceipts(receipts, steps)
  const lastSteps = pieces.findLastIndex((p) => p.kind === "steps")
  const loose = placed.loose.length > 0 ? <DecidedCard items={placed.loose.map((receipt) => ({ receipt }))} /> : null
  const thought = live.thinking
  const tone = toneOf(ctx.agents, live.agentId)
  const name = agentName(ctx.agents, live.agentId)

  const current = [...steps].reverse().find((s) => s.status === "running" || s.status === "waiting")
  const waiting = mine.length > 0 || current?.status === "waiting"
  const idle = text === "" && steps.length === 0
  const label = live.paused ? t("activity.paused") : waiting
    ? t("approval.waitsFor", { agent: name })
    : current ? current.title
    : thought.now ? t("activity.thinking")
    : idle ? t("activity.waitingFor", { provider: providerLabel(splitModel(live.model)[0]) })
    : t("activity.working")
  // The face shows what it is doing: a step running, the model thinking, or only waiting for the model to answer.
  const elapsed = live.startedAt && now - live.startedAt >= 5000 && !waiting && !live.paused ? formatDuration(now - live.startedAt) : undefined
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
          <Fragment key={piece.key}>
            {cutAtAnswers(piece.steps, (s) => s.id, placed.on).map((part) =>
              part.kind === "decided" ? <DecidedCard key={part.items[0]!.receipt.approval.id} items={part.items} /> : part.kind === "asked" ? <AskedCard key={part.asked.id} asked={part.asked} agentId={live.agentId} /> : <LiveGroup key={`${turnId}-g-${part.steps[0]!.id}`} groupKey={`${turnId}-g-${part.steps[0]!.id}`} steps={part.steps} />
            )}
            {n === lastSteps ? loose : null}
          </Fragment>
        )
      )}
      {lastSteps < 0 ? loose : null}
      {thought.now && !onCard && lastWords(thought.text, 240) ? <p className="m-0 line-clamp-2 text-small text-fg-dim">{lastWords(thought.text, 240)}</p> : null}
      {/* The agent's reason says why, in its own voice, when it wrote nothing else first. */}
      {text.trim() === "" && (connect ?? login)?.args.trim() ? <Markdown text={(connect ?? login)!.args} bubble /> : null}
      {requests.map((a) => <RequestCard key={a.id} approval={a} />)}
      {proposalOut ? <ProposalRow /> : null}
      {connect ? <ConnectCard approval={connect} onConnect={() => (ctx.actions.decide(connect.id, "approved"), navigate(paths.connect(connect.summary)))} onDecline={() => ctx.actions.decide(connect.id, "denied")} /> : null}
      {login ? <LoginRequestCard approval={login} onDecide={(outcome) => ctx.actions.decide(login.id, outcome)} /> : null}
      {page ? <PageCard approval={page} onSave={() => ctx.actions.decide(page.id, "approved")} onIgnore={() => ctx.actions.decide(page.id, "denied")} /> : null}
      {!onCard ? (
        <div className="flex min-h-(--control-h-sm) items-center gap-2 text-small" role="status">
          {live.paused ? <Pause size={16} className="text-fg-muted" aria-hidden /> : null}
          {waiting ? <span className="inline-flex w-4 justify-center"><Clock size={16} className="text-warning" aria-hidden /></span> : null}
          <span className={LABEL[waiting ? "waiting" : idle || live.paused ? "idle" : "working"]}>{label}</span>
          {elapsed ? <span className="text-fg-dim tabular-nums">· {elapsed}</span> : null}
          <IconButton icon={Rectangle} label={t("composer.stop")} className="ml-0.5 size-(--control-h-xs) min-w-0 text-fg-muted data-[hovered]:bg-control data-[hovered]:text-fg [&_svg]:size-3 [&_svg]:fill-current" onPress={() => ctx.actions.stop(stopTurn)} />
        </div>
      ) : null}
    </>
  )
  return <ReplyFrame who={{ name, agentId: live.agentId, color: tone.color, position: tone.position }} state={live.paused ? "idle" : waiting || proposalOut ? "waiting" : "working"} column={column} />
}
