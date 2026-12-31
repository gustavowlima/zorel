// The reply being written: its steps as they happen, the text revealed smoothly, and what it does now (a light sweeps
// across it; plainly while it waits), the time only after 5 s, and Stop beside it. Only this row draws per token.
import { proposalOf } from "@zorel/client"
import { ConnectCard } from "./connect-card"
import { LoginRequestCard } from "../../../components/vault/login-request"
import { PageCard, isPage } from "./page-card"
import { ProposalRow } from "./proposal-row"
import { paths } from "../../../shell/navigation"
import { isConnect, isLoginRequest, isQuestion } from "../../../shell/rules"
import { formatDuration, t } from "@zorel/i18n"
import { cx, IconButton } from "@zorel/ui"
import { BrowserCard } from "./browser-card"
import { FRAME, SHIMMER } from "./parts"
import { Rectangle } from "@zorel/icons"
import { useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../../engine"
import { toneOf, useChatCtx } from "../chat-context"
import { Markdown } from "../markdown"
import { agentName, splitModel, providerLabel } from "../model/labels"
import { agentStep, cutAtAnswers, lastWords, placeReceipts, shownText } from "../model/rules"
import { m } from "../messages"
import { useRevealed } from "../use-revealed"
import { ReplyFrame } from "./reply-frame"
import { DecidedCard, isYesNo, RequestCard } from "./request-card"
import { Aside, layOut, LiveStep, Work } from "./steps"
import { stepName } from "../model/step-names"
import { spent } from "./work-card"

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
  const loose = placed.loose.length > 0 ? <DecidedCard key="decided" items={placed.loose.map((receipt) => ({ receipt }))} /> : null
  const thought = live.thinking
  const tone = toneOf(ctx.agents, live.agentId)
  const name = agentName(ctx.agents, live.agentId)

  const current = [...steps].reverse().find((s) => s.status === "running" || s.status === "waiting")
  const waiting = mine.length > 0 || current?.status === "waiting"
  const idle = text === "" && steps.length === 0
  const doing = current && (agentStep(current) ?? stepName(current).words)
  const label = live.paused ? t("activity.paused") : waiting
    ? t("approval.waitsFor", { agent: name })
    : doing ? doing
    : thought.now ? t("activity.thinking")
    : idle ? t("activity.waitingFor", { provider: providerLabel(splitModel(live.model)[0]) })
    : t("activity.working")
  const ran = live.startedAt && !live.paused && now - live.startedAt >= 1000 ? spent(now - live.startedAt) : undefined
  // Each reply has its own Stop while several run; alone, the chat's.
  const stopTurn = ctx.chat.lives.length > 1 ? turnId : undefined

  const threadKey = `thread-${turnId}`
  const { thread, body } = layOut({
    id: turnId,
    pieces,
    cut: (run) => cutAtAnswers(run, (s) => s.id, placed.on),
    step: (s) => <LiveStep key={s.id} stepKey={`${threadKey}-${live.steps.indexOf(steps.find((x) => x.id === s.id)!)}`} step={s} current={s.id === current?.id && s.status === "running"} />,
    loose
  })
  const thinking = lastWords(thought.text, 600)
  if (thinking) thread.push(<Aside key="thinking">{thinking}</Aside>)
  else if (!thought.now && thought.took >= 1000) thread.push(<Aside key="thinking">{t("activity.thought", { time: formatDuration(thought.took) })}</Aside>)
  const quiet = waiting || live.paused || idle
  // With a card out, the card says what it waits for: the line keeps only the work so far.
  const line = onCard ? (
    thread.length > 0 ? <Work threadKey={threadKey} label={ran ? m("worked", { time: ran }) : m("workedOnly")}>{thread}</Work> : null
  ) : (
    <div role="status">
      <Work threadKey={threadKey} look={waiting ? "waiting" : quiet ? "quiet" : "now"} label={<span className={cx("min-w-0 truncate", !quiet && SHIMMER)}>{label}</span>}>
        {thread.length > 0 ? thread : undefined}
      </Work>
    </div>
  )
  // A running step carries no arguments: the address it opens is in its title ("Open https://…", browser-tools.ts).
  const browsed = live.steps.flatMap((s) => (s.tool ? [{ tool: s.tool, args: JSON.stringify({ url: /^Open (\S+)$/.exec(s.title)?.[1] }) }] : []))
  const column = (
    <>
      {line}
      {body}
      <div className={cx(FRAME, "text-body-sm leading-5 empty:hidden")}>
        <BrowserCard agentId={live.agentId} steps={browsed} />
      </div>
      {/* The agent's reason says why, in its own voice, when it wrote nothing else first. */}
      {text.trim() === "" && (connect ?? login)?.args.trim() ? <Markdown text={(connect ?? login)!.args} /> : null}
      {requests.map((a) => <RequestCard key={a.id} approval={a} />)}
      {proposalOut ? <ProposalRow /> : null}
      {connect ? <ConnectCard approval={connect} onConnect={() => (ctx.actions.decide(connect.id, "approved"), navigate(paths.connect(connect.summary)))} onDecline={() => ctx.actions.decide(connect.id, "denied")} /> : null}
      {login ? <LoginRequestCard approval={login} onDecide={(outcome) => ctx.actions.decide(login.id, outcome)} /> : null}
      {page ? <PageCard approval={page} onSave={() => ctx.actions.decide(page.id, "approved")} onIgnore={() => ctx.actions.decide(page.id, "denied")} /> : null}
    </>
  )
  const stop = onCard ? null : (
    <IconButton icon={Rectangle} label={t("composer.stop")} className="relative size-8 min-w-0 rounded-full bg-raised text-fg-muted data-[hovered]:bg-control-hover data-[hovered]:text-fg touch:after:absolute touch:after:-inset-1.5 [&_svg]:size-3 [&_svg]:fill-current" onPress={() => ctx.actions.stop(stopTurn)} />
  )
  return <ReplyFrame who={{ name, agentId: live.agentId, color: tone.color, position: tone.position }} time={ran} end={stop} state={live.paused ? "idle" : waiting || proposalOut ? "waiting" : "working"} column={column} />
}
