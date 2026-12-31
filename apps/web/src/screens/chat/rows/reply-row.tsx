// A finished reply: who answers (face and name, unless it continues the previous one), its text cut where its steps began,
// how it ended (a warning line, or Failed with Try again / Continue), what hangs under it (copy, details, the trace chip).
import { report } from "@zorel/client"
import { formatCompact, formatCost, formatDuration, formatTime, t } from "@zorel/i18n"
import { Button, cx } from "@zorel/ui"
import { useNavigate } from "react-router"
import { chatIconButton } from "../ui"
import { Check, ErrorIcon, Copy, Refresh } from "@zorel/icons"
import { engine } from "../../../engine"
import { usePhone } from "../../../shell/phone-nav"
import { toneOf, useChatCtx } from "../chat-context"
import { agentName, modelName, splitModel, switchText } from "../model/labels"
import { ModelPicker } from "../model-picker"
import { continues, cutAtAnswers, isPass, placeReceipts, workOf } from "../model/rules"
import { ending } from "@zorel/ui/reply-ending"
import type { Message, Step } from "../types"
import { ArtifactCards } from "./artifact-cards"
import { CARDS, FRAME, ROW_ACTIONS, RowCard } from "./parts"
import { BrowserCard } from "./browser-card"
import { ReplyButton } from "./quote-card"
import { InfoButton, PassLine } from "./trace-row"
import { ReplyFrame, Separator } from "./reply-frame"
import { DecidedCard } from "./request-card"
import { Aside, changesOf, layOut, SavedStep, Work } from "./steps"
import { spent } from "./work-card"
import { m } from "../messages"
import { TaskCard } from "./task-card"
import { TurnChanges } from "./turn-changes"

/** A failed turn's way out: the chat's model picker, which answers again with what is picked. */
function OtherModel({ message }: { message: Message }) {
  const ctx = useChatCtx()
  const navigate = useNavigate()
  if (!ctx.models.some((model) => model.available)) return null
  return (
    <ModelPicker
      label={t("chat.useOtherModel")}
      value={{ model: message.model ?? "", accountId: message.accountId, effort: null, pinned: true }}
      showEffort={false}
      onChange={(choice) => ctx.actions.retryWith(choice, message.id)}
      onSetUp={(provider) => navigate(`/settings/providers/${provider}`)}
    />
  )
}

function Ending({ message, last }: { message: Message; last: boolean }) {
  const ctx = useChatCtx()
  const navigate = useNavigate()
  const end = ending(message.error, ctx.agents.find((a) => a.id === message.agentId)?.budgetPeriod)
  if (!end) return null
  // Signed out, trying again fails the same way: first the account, and once it is in, Try again is back.
  const connect = end.signedOut && message.model && !ctx.models.find((model) => model.id === message.model)?.available ? splitModel(message.model)[0] : undefined
  const action = !last ? null : connect ? (
    <Button size="sm" variant="primary" onPress={() => navigate(`/settings/providers/${connect}`)}>{t("accounts.connect")}</Button>
  ) : (
    <Button size="sm" onPress={() => ctx.actions.retry(message.id)}>
      <Refresh size={16} aria-hidden />
      {message.error === "reply_limit" ? t("chat.continue") : t("chat.retry")}
    </Button>
  )
  if (end.tone === "warning")
    return (
      <div className="flex items-center gap-3 text-warning">
        <span className="flex-1">{end.text}</span>
        {action}
      </div>
    )
  return (
    <RowCard className="flex flex-wrap items-center gap-x-3 gap-y-4 p-4" role="alert">
      <ErrorIcon size={20} className="shrink-0 self-start text-danger" aria-hidden />
      <div className="min-w-0 flex-1 basis-56 wrap-anywhere">
        <strong className="font-medium">{t("chat.failed")}</strong>
        <p className="m-0 mt-1 text-fg-secondary">{end.text}</p>
      </div>
      {last ? <OtherModel message={message} /> : null}
      {action}
    </RowCard>
  )
}

/** The details behind the info mark: model, tokens, how long, which account and what it cost (a subscription shows the API equivalent, not a charge). */
function detailsOf(message: Message, ctx: ReturnType<typeof useChatCtx>): string[] {
  const account = ctx.accounts.find((a) => a.id === message.accountId)
  return [
    message.model ? modelName(message.model, ctx.models) : undefined,
    message.inputTokens > 0 || message.outputTokens > 0 ? t("chat.tokens", { input: formatCompact(message.inputTokens), output: formatCompact(message.outputTokens) }) : undefined,
    message.durationMs !== null && message.durationMs >= 1000 ? formatDuration(message.durationMs) : undefined,
    account?.label,
    message.cost !== null ? (account?.kind === "subscription" ? `${t("usage.apiEquivalent")} ${formatCost(message.cost)}` : formatCost(message.cost)) : undefined
  ].filter((x): x is string => !!x)
}

export function ReplyRow({ index }: { index: number }) {
  const ctx = useChatCtx()
  const phone = usePhone()
  const { messages } = ctx.chat
  const message = messages[index]
  if (!message) return null
  if (isPass(message)) return <PassLine message={message} />
  const continued = continues(messages, index)
  const last = index + 1 === messages.length && !ctx.busy
  const work = workOf(message.steps)
  // A teammate's report on a task shows as its card, in place of the text.
  const found = report(message.text)
  const pieces = engine.chats.logic.interleave(found ? "" : message.text, work, (s: Step) => (s.at === undefined ? undefined : Math.max(0, s.at)))
  const lastBubble = pieces.findLast((p) => p.kind === "text")?.text // the one the row's buttons sit under
  // A question's answer is in its step (shown as a card in the reply), not repeated as a receipt.
  const receipts = placeReceipts(ctx.chat.receipts.filter((r) => r.approval.turnId === message.turnId && r.approval.kind !== "question"), work)
  const threadKey = `thread-${message.turnId ?? message.id}`
  // A thought shows before the action that followed it; one that nothing followed, at the thread's end.
  const thoughts = new Map(message.steps.flatMap((s, i) => (s.tool === "thought" ? [[s, i] as const] : [])))
  const thoughtsBefore = (end: number) =>
    [...thoughts].filter(([, i]) => i < end).map(([s, i]) => {
      thoughts.delete(s)
      const words = [s.detail, s.args, s.result].find((w) => w && w.trim() !== "")
      if (words) return <Aside key={`thought-${i}`}>{words}</Aside>
      return (s.ms ?? 0) >= 1000 ? <Aside key={`thought-${i}`}>{t("activity.thought", { time: formatDuration(s.ms!) })}</Aside> : null
    })
  const { thread, body } = layOut({
    id: message.id,
    pieces,
    // A saved step has no id: a question in it is named by its place in the reply.
    cut: (steps) => cutAtAnswers(steps, (s) => `${message.id}-q${message.steps.indexOf(s)}`, receipts.on),
    step: (s) => {
      const n = work.indexOf(s)
      return [...thoughtsBefore(message.steps.indexOf(s)), <SavedStep key={`${threadKey}-${n}`} stepKey={`${threadKey}-${n}`} step={s} changes={changesOf(s, work, message.changes)} />]
    },
    loose: receipts.loose.length > 0 ? <DecidedCard key="decided" items={receipts.loose.map((receipt) => ({ receipt }))} /> : null
  })
  if (thread.length > 0) thread.push(...thoughtsBefore(message.steps.length))
  const took = message.durationMs ?? message.steps.reduce((sum, s) => sum + (s.ms ?? 0), 0)
  const tone = toneOf(ctx.agents, message.agentId)
  const model = message.model ? modelName(message.model, ctx.models) : undefined
  const details = detailsOf(message, ctx)
  const time = formatTime(message.at)
  const copied = ctx.copied === message.id
  const column = (
    <>
      {thread.length > 0 ? <Work threadKey={threadKey} label={took >= 1000 ? m("worked", { time: spent(took) }) : m("workedOnly")}>{thread}</Work> : null}
      {body}
      {found ? <TaskCard report={found} /> : null}
      <div className={CARDS}>
        <ArtifactCards message={message} />
      </div>
      <BrowserCard agentId={message.agentId} model={message.model} steps={message.steps} messageId={message.id} />
      {/* What it touched, a line each, in one frame (none: it isn't drawn). */}
      <div className={cx(FRAME, "flex flex-col divide-y divide-border text-body-sm leading-5 empty:hidden")}>
        <TurnChanges message={message} />
      </div>
      <Ending message={message} last={last} />
    </>
  )
  const tail = (
    <div className={ROW_ACTIONS}>
      {lastBubble && !found ? <ReplyButton message={{ ...message, text: lastBubble }} /> : null}
      {message.text ? (
        <button type="button" className={chatIconButton} aria-label={copied ? t("common.copied") : t("common.copy")} onClick={() => ctx.actions.copy(message.id, message.text)}>
          {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
        </button>
      ) : null}
      <InfoButton index={index} details={details} />
      {continued ? <span className="text-small leading-small text-fg-muted">{time}</span> : null}
    </div>
  )
  return (
    <div className="group/row relative flex flex-col gap-4" tabIndex={phone ? -1 : undefined}>
      {message.switches.map((sw, n) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: switches are an append-only list with no id.
        <Separator key={n} text={switchText(sw, ctx.accounts, ctx.models)} />
      ))}
      <ReplyFrame who={continued ? undefined : { name: agentName(ctx.agents, message.agentId), agentId: message.agentId, color: tone.color, position: tone.position, model }} time={time} column={column} tail={tail} />
    </div>
  )
}
