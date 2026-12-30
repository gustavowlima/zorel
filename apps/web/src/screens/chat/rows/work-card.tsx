// What one request became (spec 062): its title and how far along it is, then a line per part with who does it and how it
// stands. Three columns that never move, one line each, no colour but the bar's and what waits for the person. A line opens
// the part beside the chat; its button answers what the part asks. Once everything is ready it folds to its title.
import { formatDuration } from "@zorel/i18n"
import { Check, ChevronRight } from "@zorel/icons"
import { AgentFace, Collapse, cx } from "@zorel/ui"
import { useEffect, useState } from "react"
import { time } from "../../agenda/format"
import { inSentence } from "../../tasks/rules"
import { toneOf, useChatCtx } from "../chat-context"
import { m } from "../messages"
import { agentName } from "../model/labels"
import { workKey } from "../model/rules"
import { isDone, type Part, type Work } from "../model/works"
import { AnswerButton } from "./answer-dialog"
import { BARE, RowCard } from "./parts"

const MINUTE = 60_000
/** Whole minutes ("6 min"); seconds only in the first one. */
export const spent = (ms: number) => formatDuration(ms < MINUTE ? Math.max(1000, ms) : Math.round(ms / MINUTE) * MINUTE)

/** The time since the request, a step a minute, while it goes on. */
export function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), MINUTE)
    return () => clearInterval(id)
  }, [])
  return <span className="flex-none">{spent(now - since)}</span>
}

/** How a part stands, in words. */
function stateText({ task, state, subs, isNew }: Part): string {
  if (state === "ready" && task.kind === "review") return m(task.verdict === "changes_requested" ? "partChanges" : "partApproved")
  if (state === "working" && subs.length) return m("partWorkingOf", { done: subs.filter(isDone).length, total: subs.length })
  return state === "queued" && isNew ? m("partNew") : m(`part_${state}`)
}

/** The same, and what it waits for: a time, or a command with the time so far, whose name is cut before its time is. */
export function PartState({ part }: { part: Part }) {
  if (!part.wait) return <span className="flex-none">{stateText(part)}</span>
  if (part.wait.until != null) return <span className="flex-none" title={part.wait.why}>{m("partWaitsUntil", { time: time(part.wait.until, Date.now()) })}</span>
  return <span className="flex min-w-0" title={part.wait.why}><span className="truncate">{m("partWaitsFor", { what: inSentence(part.wait.why) })}</span><span className="flex-none">,&nbsp;<Elapsed since={part.wait.startedAt} /></span></span>
}

function PartLine({ part }: { part: Part }) {
  const { agents, actions } = useChatCtx()
  const { task, state, agentIds, approval } = part
  const names = agentIds.map((id) => agentName(agents, id)).join(", ")
  return (
    <li className="flex items-center rounded-control hover:bg-hover">
      <button type="button" className={cx(BARE, "flex min-h-(--control-h) min-w-0 flex-1 items-center gap-2.5 px-3")} onClick={() => actions.openPart(task.id)}>
        <AgentFace {...toneOf(agents, task.agentId)} size={18} working={state === "working"} />
        <span className="min-w-0 flex-1 truncate text-fg-secondary">
          {task.title}
          <span className="ml-2 text-small text-fg-dim">{names}</span>
        </span>
        {approval ? null : <span className={cx("flex text-small text-fg-dim tabular-nums", part.wait ? "max-w-3/5 min-w-0" : "flex-none")}><PartState part={part} /></span>}
      </button>
      {approval ? <AnswerButton className="mr-3" approval={approval} about={task.title} onPress={() => actions.answer(approval.id)} /> : null}
    </li>
  )
}

export function WorkCard({ work }: { work: Work }) {
  const { open, actions } = useChatCtx()
  const { title, parts, ready, total, percent, ended } = work
  const key = workKey(work.id)
  const lines = <ul className="m-0 flex list-none flex-col p-0">{parts.map((part) => <PartLine key={part.task.id} part={part} />)}</ul>
  const dropped = total === 0
  if (ended) {
    const shown = open.has(key)
    return (
      <RowCard as="section" aria-label={title} data-work={work.id} className="p-1">
        <button type="button" className={cx(BARE, "flex w-full items-center gap-2.5 rounded-control px-3 py-2 hover:bg-hover")} aria-expanded={shown} onClick={() => actions.toggle(key)}>
          <span className="grid size-4.5 flex-none place-items-center text-fg-muted">{dropped ? null : <Check size={16} aria-hidden />}</span>
          <span className="min-w-0 flex-1">
            <strong className="block truncate text-lead leading-lead font-semibold">{title}</strong>
            <span className="block text-small leading-small text-fg-muted">{dropped ? m("part_dropped") : m(total === 1 ? "workDoneOne" : "workDone", { count: total, time: spent(work.endedAt - work.startedAt) })}</span>
          </span>
          <ChevronRight size={16} aria-hidden data-open={shown} className="flex-none text-fg-dim transition-transform duration-(--dur-fast) data-[open=true]:rotate-90 motion-reduce:transition-none" />
        </button>
        <Collapse open={shown}>{lines}</Collapse>
      </RowCard>
    )
  }
  const fresh = parts.filter((p) => p.isNew).length
  const moving = parts.filter((p) => p.state === "working" || (p.wait && p.wait.until == null)).length
  return (
    <RowCard as="section" aria-label={title} data-work={work.id} className="p-1">
      <div className="flex flex-col gap-2 px-3 pt-2.5 pb-3">
        <div className="flex items-baseline gap-3 text-lead leading-lead font-semibold">
          <h3 className="m-0 min-w-0 flex-1 truncate [font:inherit]" title={title}>{title}</h3>
          <span className="tabular-nums" aria-hidden>{percent}%</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-control" role="progressbar" aria-label={m("workProgress")} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-primary transition-[width] duration-(--dur) motion-reduce:transition-none" style={{ width: `${percent}%` }} />
        </div>
        <div className="flex gap-3 text-small leading-small text-fg-muted tabular-nums">
          <span className="min-w-0 flex-1">{[m("workReady", { ready, total }), fresh ? m(fresh === 1 ? "workNewOne" : "workNew", { count: fresh }) : moving ? m("workMoving", { count: moving }) : ""].filter(Boolean).join(" · ")}</span>
          <Elapsed since={work.startedAt} />
        </div>
      </div>
      {lines}
    </RowCard>
  )
}
