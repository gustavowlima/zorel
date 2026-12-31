// A request of an agent, where it was made: while it waits, the one card of every request (inbox/approval-card.tsx) inside the reply
// (or under the task) that asked; once answered, one line that opens to what was asked and what came of it.
import { formatTime, t } from "@zorel/i18n"
import { Ban, ChevronDown, Clock, Success } from "@zorel/icons"
import { Collapse, cx } from "@zorel/ui"
import type { ReactNode } from "react"
import { actionOf, capitalized, receiptTitle, requestBody } from "../../../shell/rules"
import { ApprovalCard } from "../../inbox/approval-card"
import { RequestContent } from "../../inbox/request-frame"
import { type ChatActions, useChatCtx } from "../chat-context"
import { m } from "../messages"
import type { Approval, Receipt, Step, WorkStep } from "../types"
import { BARE, CodeBox, FRAME, MONO } from "./parts"

/** Any open request. `data-request` is how the transcript finds its card on screen. `who`: it stands outside its agent's reply, so it says whose it is. */
export function RequestCard({ approval: a, who = false, look, decide }: { approval: Approval; who?: boolean; look?: "bare"; decide?: ChatActions["decide"] }) {
  const { agents, actions, drafts } = useChatCtx()
  return (
    <div data-request={look ? undefined : a.id} className="flex flex-col">
      <ApprovalCard approval={a} agents={agents} who={who} onDecide={decide ?? actions.decide} draft={drafts[a.id]} onDraft={(d) => actions.draft(a.id, d)} {...(look && { look })} />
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

/** The list of what was answered, one after the other. */
export const ANSWERED = cx(FRAME, "m-0 flex min-w-0 list-none flex-col divide-y divide-border p-0")

const RESULT = { yes: { icon: Success, tone: "text-success" }, no: { icon: Ban, tone: "text-fg-muted" }, late: { icon: Clock, tone: "text-fg-muted" } } as const

/** A line of something already answered: how it ended, what it was, the answer and its time at the end; a press opens the rest. */
export function AnsweredLine({ lineKey, result, title, end, children }: { lineKey: string; result: keyof typeof RESULT; title: ReactNode; end: ReactNode; children?: ReactNode }) {
  const ctx = useChatCtx()
  const open = ctx.open.has(lineKey)
  const line = "flex min-h-10 w-full min-w-0 items-center gap-2.5 px-4 text-body-sm leading-5 text-fg touch:min-h-11"
  const { icon: Icon, tone } = RESULT[result]
  const words = (
    <>
      <Icon size={16} className={cx("flex-none", tone)} aria-hidden />
      <span className="min-w-0 flex-1 truncate">{title}</span>
      <span className="flex max-w-1/2 flex-none items-center gap-1.5 text-small text-fg-muted">{end}</span>
    </>
  )
  if (!children) return <div className={line}>{words}</div>
  return (
    <div className="flex min-w-0 flex-col">
      <button type="button" className={cx(BARE, line, "hover:bg-hover")} aria-expanded={open} aria-controls={`${lineKey}-body`} onClick={() => ctx.actions.toggle(lineKey)}>
        {words}
        <ChevronDown size={16} aria-hidden data-open={open} className="-mr-1 flex-none text-fg-dim transition-[rotate] duration-(--dur-fast) data-[open=true]:rotate-180 motion-reduce:transition-none" />
      </button>
      <Collapse open={open}>
        <div id={`${lineKey}-body`} className="flex flex-col gap-2 pr-4 pb-3.5 pl-10.5 text-small text-fg-muted">{children}</div>
      </Collapse>
    </div>
  )
}

function DecidedItem({ receipt, step }: Decided) {
  const ctx = useChatCtx()
  const { approval: a, reason, at, outcome } = receipt
  const body = a.proposal ? undefined : requestBody(a)
  const text = a.kind === "command" && body?.look === "code" ? body.text : undefined
  const result = step ? ("output" in step ? step.output : step.result) : ""
  return (
    <li className="flex min-w-0 flex-col">
      <AnsweredLine
        lineKey={`request-${a.id}`}
        result={outcome === "expired" ? "late" : outcome === "denied" ? "no" : "yes"}
        title={text ? <span className={MONO}>{pastFolder(text)}</span> : askedTo(a)}
        end={
          <>
            <span className="truncate">{answerOf(receipt, ctx)}</span>
            {at ? <span className="flex-none tabular-nums">{formatTime(at)}</span> : null}
          </>
        }
      >
        {body || result || a.cwd ? (
          <>
            {text ? <span>{askedTo(a)}</span> : null}
            {body ? <RequestContent body={body} /> : null}
            {result ? <div className="max-h-60 overflow-auto"><CodeBox text={result} tone="muted" /></div> : null}
            {a.cwd ? <p className="m-0 wrap-anywhere">{t("approval.folder", { path: a.cwd })}</p> : null}
          </>
        ) : null}
      </AnsweredLine>
      {reason ? <p className="m-0 pr-4 pb-2.5 pl-10.5 text-small text-fg-muted wrap-anywhere">“{reason}”</p> : null}
    </li>
  )
}

/** The requests answered one after the other, a line each. */
export function DecidedCard({ items }: { items: ReadonlyArray<Decided> }) {
  return (
    <fieldset aria-label={m("decided")} className="m-0 min-w-0 border-0 p-0">
      <ul className={ANSWERED}>{items.map((item) => <DecidedItem key={item.receipt.approval.id} {...item} />)}</ul>
    </fieldset>
  )
}
