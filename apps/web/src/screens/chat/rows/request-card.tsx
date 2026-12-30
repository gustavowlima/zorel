// A request of an agent, where it was made: while it waits, a card with a thin amber ring and its buttons, inside the reply
// (or under the task) that asked; once answered, one quiet line that opens to what was asked and what came of it.
import { formatTime, t } from "@zorel/i18n"
import { ChevronRight } from "@zorel/icons"
import { AgentFace, Button, Collapse, cx } from "@zorel/ui"
import type { ReactNode } from "react"
import { actionOf, approvalTitle, capitalized, isAskMe, isConnect, isLoginRequest, isQuestion, receiptTitle, requestText } from "../../../shell/rules"
import { ApprovalCard, QuestionActions, QuestionBody, useAnswer } from "../../inbox/approval-card"
import { type ChatActions, toneOf, useChatCtx } from "../chat-context"
import { m } from "../messages"
import { agentName } from "../model/labels"
import type { Approval, Receipt, Step, WorkStep } from "../types"
import { BARE, CodeBox, ENTER, MONO, WAIT_CARD } from "./parts"

/** A yes or no; the others (a question, a service to connect, a login) have a card of their own. */
export const isYesNo = (a: Approval) => !isQuestion(a) && !isAskMe(a) && !isConnect(a) && !isLoginRequest(a)

/** What a yes or no wants to do ("Wants to run a command on this computer"). */
export const yesNoDoing = (a: Approval, name: string) => (a.title && !a.proposal ? m("wants", { action: actionOf(a.title) }) : approvalTitle(a, name))

/** Exactly what a yes lets happen, whole: a long one scrolls, nothing is left out without saying so. */
export function YesNoBody({ approval: a }: { approval: Approval }) {
  const { agents } = useChatCtx()
  const text = requestText(a)
  return (
    <div className="flex flex-col gap-1">
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a long command scrolls, and the keyboard must reach its end. */}
      {text ? <pre className={cx("m-0 max-h-60 overflow-auto text-small leading-5 whitespace-pre-wrap break-words text-fg", MONO)} tabIndex={0}>{text}</pre> : null}
      {a.cwd ? <p className="m-0 text-small text-fg-muted wrap-anywhere">{t("approval.folder", { path: a.cwd })}</p> : null}
      {a.review ? <p className="m-0 text-small text-fg-muted">{t(`approval.review.${a.review.verdict ?? "none"}`, { agent: agentName(agents, a.review.by) })}</p> : null}
    </div>
  )
}

export function YesNoActions({ approval: a, decide }: { approval: Approval; decide: ChatActions["decide"] }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="primary" onPress={() => decide(a.id, "approved")}>{t("approval.allow")}</Button>
      <Button variant="secondary" onPress={() => decide(a.id, "denied")}>{t("approval.deny")}</Button>
      {a.alwaysKey !== null ? <Button variant="ghost" aria-description={t("approval.allowAlwaysHint")} onPress={() => decide(a.id, "always")}>{t("approval.allowAlways")}</Button> : null}
    </div>
  )
}

/** The card of a request that waits. `who`: it stands outside its agent's reply, so it says whose it is. */
function WaitFrame({ agentId, who, label, children }: { agentId: string | null; who: boolean; label: string; children: ReactNode }) {
  const tone = toneOf(useChatCtx().agents, agentId)
  return (
    <section aria-label={label} className={cx("flex w-full flex-col gap-3 p-4", WAIT_CARD, ENTER)}>
      {who ? (
        <div className="flex items-center gap-2 text-small text-fg-muted">
          <AgentFace {...tone} size={20} />
          <span className="min-w-0 truncate">{tone.name}</span>
        </div>
      ) : null}
      {children}
    </section>
  )
}

function YesNoCard({ approval: a, who }: { approval: Approval; who: boolean }) {
  const { agents, actions } = useChatCtx()
  const name = agentName(agents, a.agentId)
  return (
    <WaitFrame agentId={a.agentId} who={who} label={t("chat.tray.asks", { agent: name })}>
      <strong className="text-lead leading-lead font-semibold wrap-anywhere">{yesNoDoing(a, name)}</strong>
      <YesNoBody approval={a} />
      <YesNoActions approval={a} decide={actions.decide} />
    </WaitFrame>
  )
}

function QuestionRequest({ approval: a, who }: { approval: Approval; who: boolean }) {
  const { agents, actions, drafts } = useChatCtx()
  const answer = useAnswer(a, actions.decide, drafts[a.id], (d) => actions.draft(a.id, d))
  return (
    <WaitFrame agentId={a.agentId} who={who} label={t("question.label", { agent: agentName(agents, a.agentId) })}>
      <QuestionBody answer={answer} />
      <div className="flex flex-wrap gap-2"><QuestionActions answer={answer} size="sm" /></div>
    </WaitFrame>
  )
}

/** Any open request. `data-request` is how the transcript finds its card on screen. */
export function RequestCard({ approval: a, who = false }: { approval: Approval; who?: boolean }) {
  const { actions } = useChatCtx()
  return (
    <div data-request={a.id} className="flex flex-col">
      {isYesNo(a) ? <YesNoCard approval={a} who={who} /> : isQuestion(a) ? <QuestionRequest approval={a} who={who} /> : <ApprovalCard approval={a} onDecide={actions.decide} />}
    </div>
  )
}

export interface Decided {
  receipt: Receipt
  /** The step it let run (or stopped); none when no step names it. */
  step?: Step | WorkStep | undefined
}

/** "Allowed by Bia": the name only when it was someone else. */
function answerOf({ outcome, personId }: Receipt, ctx: ReturnType<typeof useChatCtx>): string {
  const word = { approved: t("approval.approved"), always: m("alwaysAllowed"), denied: t("approval.denied"), expired: m("unanswered") }[outcome]
  const name = personId && personId !== ctx.me ? ctx.people.find((p) => p.id === personId)?.name : undefined
  return name ? m("decidedBy", { word, name }) : word
}

/** What it asked to do, without its name ("Asked to run a command on this computer"). */
const askedTo = (a: Approval): string => capitalized(a.title && !a.proposal ? m("askedTo", { action: actionOf(a.title) }) : receiptTitle(a))

/** A long command cut short starts at what it does, not at the "cd <folder> &&" before it. */
export const pastFolder = (text: string): string => text.replace(/^cd\s+\S+\s*(?:&&|;|\n)\s*(?=\S)/, "")

/** A quiet line of something already answered; a press opens the rest. */
export function AnsweredLine({ lineKey, summary, children }: { lineKey: string; summary: ReactNode; children?: ReactNode }) {
  const ctx = useChatCtx()
  const open = ctx.open.has(lineKey)
  const line = "flex min-h-7 w-full min-w-0 items-center gap-2 text-small leading-small text-fg-muted touch:min-h-11"
  if (!children) return <div className={line}>{summary}</div>
  return (
    <div className="flex min-w-0 flex-col">
      <button type="button" className={cx(BARE, line, "hover:text-fg")} aria-expanded={open} aria-controls={`${lineKey}-body`} onClick={() => ctx.actions.toggle(lineKey)}>
        {summary}
        <ChevronRight size={16} aria-hidden data-open={open} className="flex-none text-fg-dim transition-[rotate] duration-(--dur-fast) data-[open=true]:rotate-90 motion-reduce:transition-none" />
      </button>
      <Collapse open={open}>
        <div id={`${lineKey}-body`} className="flex flex-col gap-1.5 pt-0.5 pb-1 text-small text-fg-muted">{children}</div>
      </Collapse>
    </div>
  )
}

function DecidedItem({ receipt, step }: Decided) {
  const ctx = useChatCtx()
  const { approval: a, reason, at } = receipt
  const text = a.proposal ? "" : requestText(a)
  const command = a.kind === "command" && text !== ""
  const result = step ? ("output" in step ? step.output : step.result) : ""
  const summary = (
    <>
      <span className={cx("min-w-0 truncate text-fg", command && MONO)}>{command ? pastFolder(text) : askedTo(a)}</span>
      <span className="flex-none">{answerOf(receipt, ctx)}</span>
      {at ? <span className="flex-none tabular-nums">{formatTime(at)}</span> : null}
    </>
  )
  return (
    <li className="flex min-w-0 flex-col">
      <AnsweredLine lineKey={`request-${a.id}`} summary={summary}>
        {text || result || a.cwd ? (
          <>
            {command ? <span>{askedTo(a)}</span> : null}
            {text ? <CodeBox text={text} /> : null}
            {result ? <div className="max-h-60 overflow-auto"><CodeBox text={result} tone="muted" /></div> : null}
            {a.cwd ? <p className="m-0 wrap-anywhere">{t("approval.folder", { path: a.cwd })}</p> : null}
          </>
        ) : null}
      </AnsweredLine>
      {reason ? <p className="m-0 text-small text-fg-muted wrap-anywhere">“{reason}”</p> : null}
    </li>
  )
}

/** The requests answered one after the other, a line each. */
export function DecidedCard({ items }: { items: ReadonlyArray<Decided> }) {
  return (
    <fieldset aria-label={m("decided")} className="m-0 min-w-0 border-0 p-0">
      <ul className="m-0 flex list-none flex-col p-0">{items.map((item) => <DecidedItem key={item.receipt.approval.id} {...item} />)}</ul>
    </fieldset>
  )
}
