// A finished reply: who answers (face and name, unless it continues the previous one), its text cut where its steps began,
// how it ended (a warning line, or Failed with Try again / Continue), what hangs under it (copy, details, the trace chip).
import { report } from "@zorel/client"
import { formatCompact, formatCost, formatDuration, formatTime, t } from "@zorel/i18n"
import { Button, Menu } from "@zorel/ui"
import { chatIconButton } from "../ui"
import { Check, ChevronDown, ErrorIcon, Copy, Refresh } from "@zorel/icons"
import { engine } from "../../../engine"
import { usePhone } from "../../../shell/phone-nav"
import { toneOf, useChatCtx } from "../chat-context"
import { Markdown } from "../markdown"
import { agentName, modelName, providerLabel, splitModel, switchText } from "../model/labels"
import { continues, cutAtAnswers, isPass, placeReceipts, workOf } from "../model/rules"
import { ending } from "@zorel/ui/reply-ending"
import type { Message, Step } from "../types"
import { ArtifactCards } from "./artifact-cards"
import { AskedCard } from "./asked-card"
import { LINK, ROW_ACTIONS, RowCard } from "./parts"
import { BrowserCard } from "./browser-card"
import { ReplyButton } from "./quote-card"
import { InfoButton, PassLine } from "./trace-row"
import { ReplyFrame, Separator } from "./reply-frame"
import { DecidedCard } from "./request-card"
import { Activity } from "./steps"
import { TaskCard } from "./task-card"
import { TurnChanges } from "./turn-changes"

/** A failed turn's way out: a menu of the models ready on the other providers (the one that failed would likely fail again). */
function OtherModel({ messageId, failed }: { messageId: string; failed: string | null }) {
  const ctx = useChatCtx()
  const failedProvider = failed ? splitModel(failed)[0] : undefined
  const seen = new Set<string>()
  const choices = ctx.models
    .filter((model) => model.available && !model.id.endsWith("…") && splitModel(model.id)[0] !== failedProvider && !seen.has(model.id) && seen.add(model.id))
    .slice(0, 8)
    .map((model) => ({ id: model.id, label: `${modelName(model.id, ctx.models)} · ${providerLabel(splitModel(model.id)[0])}` }))
  if (choices.length === 0) return null
  return (
    <Menu
      trigger={
        <Button size="sm" aria-label={t("chat.useOtherModelHint")}>
          {t("chat.useOtherModel")}
          <ChevronDown size={16} aria-hidden />
        </Button>
      }
      items={choices}
      onAction={(model) => ctx.actions.retryWith(model, messageId)}
    />
  )
}

function Ending({ message, last }: { message: Message; last: boolean }) {
  const ctx = useChatCtx()
  const end = ending(message.error, ctx.agents.find((a) => a.id === message.agentId)?.budgetPeriod)
  if (!end) return null
  const action = !last ? null : (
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
    <RowCard surface className="flex flex-wrap items-center gap-3 px-3 py-2.5" role="alert">
      <ErrorIcon size={16} className="shrink-0 text-danger" aria-hidden />
      <div className="min-w-0 flex-1 basis-48 wrap-anywhere">
        <strong className="font-medium">{t("chat.failed")}</strong>
        <p className="m-0 mt-0.5 text-fg-secondary">{end.text}</p>
      </div>
      {last ? <OtherModel messageId={message.id} failed={message.model} /> : null}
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
  const thoughts = message.steps.filter((s) => s.tool === "thought")
  // A teammate's report on a task shows as its card, in place of the text.
  const found = report(message.text)
  const pieces = engine.chats.logic.interleave(found ? "" : message.text, work, (s: Step) => (s.at === undefined ? undefined : Math.max(0, s.at)))
  const groups = pieces.filter((p) => p.kind === "steps").length
  const lastBubble = pieces.findLast((p) => p.kind === "text")?.text // the one the row's buttons sit under
  // A question's answer is in its step (shown as a card in the reply), not repeated as a receipt.
  const receipts = placeReceipts(ctx.chat.receipts.filter((r) => r.approval.turnId === message.turnId && r.approval.kind !== "question"), work)
  const loose = receipts.loose.length > 0 ? <DecidedCard key="decided" items={receipts.loose.map((receipt) => ({ receipt }))} /> : null
  const lastSteps = pieces.findLastIndex((p) => p.kind === "steps")
  let first = true
  const column = pieces.map((piece, n) => {
    // biome-ignore lint/suspicious/noArrayIndexKey: pieces come from one message in a fixed order and have no id.
    if (piece.kind === "text") return <Markdown key={`${message.id}-t${n}`} text={piece.text} bubble />
    // The steps stay where they were while it worked: open for a reply with a turn (its chip below opens the full trace), folded for an older one.
    // What the person answered (a question, a request) is its own card, with the answer; the rest of the run stays one fold.
    const cuts = cutAtAnswers(piece.steps, (s) => `${message.id}-q${message.steps.indexOf(s)}`, receipts.on)
    const whole = groups === 1 && cuts.filter((c) => c.kind === "steps").length === 1 // one fold for the whole reply: it took what the reply took
    const parts = cuts.map((part) => {
      if (part.kind === "decided") return <DecidedCard key={part.items[0]!.receipt.approval.id} items={part.items} />
      if (part.kind === "asked") return <AskedCard key={part.asked.id} asked={part.asked} agentId={message.agentId} />
      const all = [...(first ? thoughts : []), ...part.steps]
      first = false
      const took = whole ? (message.durationMs ?? undefined) : all.reduce((sum, s) => sum + (s.ms ?? 0), 0)
      // A group is named by its first step's place in the reply, so a question cut in around it does not make it a new one.
      const groupKey = `${message.id}-g${message.steps.indexOf(part.steps[0]!)}`
      return <Activity key={groupKey} groupKey={groupKey} steps={all} took={took} openByDefault={!!message.turnId} />
    })
    return n === lastSteps ? [...parts, loose] : parts
  })
  const tone = toneOf(ctx.agents, message.agentId)
  const model = message.model ? modelName(message.model, ctx.models) : undefined
  const details = detailsOf(message, ctx)
  const time = formatTime(message.at)
  const copied = ctx.copied === message.id
  const end = ending(message.error, ctx.agents.find((a) => a.id === message.agentId)?.budgetPeriod)
  const failed = !!end && end.tone !== "warning"
  const body = (
    <>
      {lastSteps < 0 ? loose : null}
      {column}
      {found ? <TaskCard report={found} /> : null}
      <TurnChanges message={message} />
      <ArtifactCards message={message} />
      <BrowserCard message={message} />
      <Ending message={message} last={last} />
    </>
  )
  const tail = (
    <>
      <div className={ROW_ACTIONS}>
        {lastBubble && !found ? <ReplyButton message={{ ...message, text: lastBubble }} /> : null}
        {message.text ? (
          <button type="button" className={chatIconButton} aria-label={copied ? t("common.copied") : t("common.copy")} onClick={() => ctx.actions.copy(message.id, message.text)}>
            {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
          </button>
        ) : null}
        <InfoButton index={index} details={details} />
        {continued ? <span className="text-small leading-small text-fg-dim">{time}</span> : null}
      </div>
    </>
  )
  return (
    <div className="group/row flex flex-col gap-4" tabIndex={phone ? -1 : undefined}>
      {message.switches.map((sw, n) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: switches are an append-only list with no id.
        <Separator key={n} text={switchText(sw, ctx.accounts, ctx.models)} />
      ))}
      <ReplyFrame who={continued ? undefined : { name: agentName(ctx.agents, message.agentId), agentId: message.agentId, color: tone.color, position: tone.position, model }} time={time} column={body} tail={tail} />
    </div>
  )
}
