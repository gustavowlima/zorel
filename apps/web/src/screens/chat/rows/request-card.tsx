// A request of an agent, where it was made: the card with its buttons in the reply (or under the task) that asked and, once
// answered, the same card, quieter, with the answer in place of the buttons (how it ended, who and when).
import { formatTime, t } from "@zorel/i18n"
import { ChevronRight, Clock, ErrorIcon, Success } from "@zorel/icons"
import { Button, Collapse, cx } from "@zorel/ui"
import { actionOf, approvalTitle, isAskMe, isConnect, isLoginRequest, isQuestion, receiptTitle, requestText } from "../../../shell/rules"
import { ApprovalCard, QuestionActions, QuestionBody, RequestText, useAnswer } from "../../inbox/approval-card"
import { type ChatActions, useChatCtx } from "../chat-context"
import { m } from "../messages"
import { agentName } from "../model/labels"
import type { Approval, Receipt, Step, WorkStep } from "../types"
import { TONE } from "../ui"
import { BARE, CodeBox } from "./parts"
import { ANSWER, FOOT, RequestFrame } from "./request-frame"

/** A yes or no; the others (a question, a service to connect, a login) have a card of their own. */
export const isYesNo = (a: Approval) => !isQuestion(a) && !isAskMe(a) && !isConnect(a) && !isLoginRequest(a)

/** What a yes or no wants to do ("Wants to run a command on this computer"). */
export const yesNoDoing = (a: Approval, name: string) => (a.title && !a.proposal ? m("wants", { action: actionOf(a.title) }) : approvalTitle(a, name))

export function YesNoBody({ approval: a }: { approval: Approval }) {
  const { agents } = useChatCtx()
  return (
    <>
      <RequestText approval={a} />
      {a.review ? <p className="m-0 text-small text-fg-muted">{t(`approval.review.${a.review.verdict ?? "none"}`, { agent: agentName(agents, a.review.by) })}</p> : null}
    </>
  )
}

export function YesNoActions({ approval: a, decide }: { approval: Approval; decide: ChatActions["decide"] }) {
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2">
      {a.cwd ? <span className="min-w-0 max-w-full truncate text-small text-fg-muted" title={a.cwd}>{t("approval.folder", { path: a.cwd })}</span> : null}
      <div className="ml-auto flex flex-wrap justify-end gap-2">
        {a.alwaysKey !== null ? <Button size="sm" aria-description={t("approval.allowAlwaysHint")} onPress={() => decide(a.id, "always")}>{t("approval.allowAlways")}</Button> : null}
        <Button size="sm" onPress={() => decide(a.id, "denied")}>{t("approval.deny")}</Button>
        <Button variant="primary" size="sm" onPress={() => decide(a.id, "approved")}>{t("approval.allow")}</Button>
      </div>
    </div>
  )
}

function YesNoCard({ approval: a }: { approval: Approval }) {
  const { agents, actions } = useChatCtx()
  const name = agentName(agents, a.agentId)
  return (
    <RequestFrame look="open" agentId={a.agentId} doing={yesNoDoing(a, name)} label={t("chat.tray.asks", { agent: name })}>
      <RequestFrame.Body look="open"><YesNoBody approval={a} /></RequestFrame.Body>
      <div className={cx(FOOT, "py-2.5 pr-2.5")}><YesNoActions approval={a} decide={actions.decide} /></div>
    </RequestFrame>
  )
}

function QuestionRequest({ approval: a }: { approval: Approval }) {
  const { agents, actions, drafts } = useChatCtx()
  const answer = useAnswer(a, actions.decide, drafts[a.id], (d) => actions.draft(a.id, d))
  return (
    <RequestFrame look="open" agentId={a.agentId} doing={m("asksQuestion")} label={t("question.label", { agent: agentName(agents, a.agentId) })}>
      <RequestFrame.Body look="open"><QuestionBody answer={answer} /></RequestFrame.Body>
      <div className={cx(FOOT, "justify-end py-2.5 pr-2.5")}>
        <div className="flex gap-2"><QuestionActions answer={answer} size="sm" /></div>
      </div>
    </RequestFrame>
  )
}

/** Any open request. `data-request` is how the transcript finds its card on screen. */
export function RequestCard({ approval: a }: { approval: Approval }) {
  const { actions } = useChatCtx()
  return (
    <div data-request={a.id} className="flex flex-col">
      {isYesNo(a) ? <YesNoCard approval={a} /> : isQuestion(a) ? <QuestionRequest approval={a} /> : <ApprovalCard approval={a} onDecide={actions.decide} />}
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

/** What it asked to do, after its name ("Rafa asked to run a command on this computer"). */
const askedTo = (a: Approval): string => (a.title && !a.proposal ? m("askedTo", { action: actionOf(a.title) }) : receiptTitle(a))

/** A long command cut short starts at what it does, not at the "cd <folder> &&" before it. */
export const pastFolder = (text: string): string => text.replace(/^cd\s+\S+\s*(?:&&|;|\n)\s*(?=\S)/, "")

/** Beyond this many characters (or lines) the request is cut to three lines until opened. */
const LONG_CHARS = 240
const LONG_LINES = 3

function DecidedItem({ receipt, step }: Decided) {
  const ctx = useChatCtx()
  const { approval: a, outcome, reason, at } = receipt
  const ok = outcome === "approved" || outcome === "always"
  const Mark = outcome === "expired" ? Clock : ok ? Success : ErrorIcon
  const text = a.proposal ? "" : requestText(a)
  const result = step ? ("output" in step ? step.output : step.result) : ""
  const long = text.length > LONG_CHARS || text.split("\n").length > LONG_LINES
  const key = `request-${a.id}`
  const open = ctx.open.has(key)
  const answer = (
    <>
      <Mark size={16} className={cx("flex-none", ok ? "text-success" : "text-warning")} aria-hidden />
      <span className={cx("min-w-0 flex-1 truncate", ok ? "text-fg-secondary" : TONE.warning)}>{answerOf(receipt, ctx)}</span>
      {at ? <span className="flex-none text-fg-dim tabular-nums">{formatTime(at)}</span> : null}
    </>
  )
  const band = cx(ANSWER, "-mt-2 w-full border-0 in-[li:only-child]:mt-0 in-[li:only-child]:border-t") // several in one card: the hairline is between them
  return (
    <li className="flex flex-col not-first:border-t not-first:border-border">
      <RequestFrame.Body look="answered">
        {text ? <CodeBox text={long && !open ? <span className="line-clamp-3">{pastFolder(text)}</span> : text} tone="muted" /> : null}
        {reason ? <p className="m-0 text-small text-fg-secondary wrap-anywhere">“{reason}”</p> : null}
        <Collapse open={open}>
          <div id={`${key}-body`} className="flex flex-col gap-2 text-small text-fg-muted">
            {result ? <div className="max-h-60 overflow-auto"><CodeBox text={result} tone="muted" /></div> : null}
            {a.cwd ? <p className="m-0 wrap-anywhere">{t("approval.folder", { path: a.cwd })}</p> : null}
          </div>
        </Collapse>
      </RequestFrame.Body>
      {long || result || a.cwd ? (
        <button type="button" className={cx(BARE, band, "hover:bg-hover")} aria-expanded={open} aria-controls={`${key}-body`} onClick={() => ctx.actions.toggle(key)}>
          {answer}
          <ChevronRight size={16} aria-hidden className="flex-none text-fg-dim transition-transform duration-(--dur-fast) data-[open=true]:rotate-90 motion-reduce:transition-none" data-open={open} />
        </button>
      ) : <div className={band}>{answer}</div>}
    </li>
  )
}

/** The requests answered one after the other: those that asked the same thing share a card, so its head is said once. */
export function DecidedCard({ items }: { items: ReadonlyArray<Decided> }) {
  const runs: Decided[][] = []
  for (const item of items) {
    const last = runs.at(-1)
    if (last && askedTo(last[0]!.receipt.approval) === askedTo(item.receipt.approval)) last.push(item)
    else runs.push([item])
  }
  return runs.map((run) => {
    const { approval } = run[0]!.receipt
    return (
      <RequestFrame key={approval.id} look="answered" agentId={approval.agentId} doing={askedTo(approval)} label={m("decided")}>
        <ul className="m-0 flex list-none flex-col p-0">{run.map((item) => <DecidedItem key={item.receipt.approval.id} {...item} />)}</ul>
      </RequestFrame>
    )
  })
}
