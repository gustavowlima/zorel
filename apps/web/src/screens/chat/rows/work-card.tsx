// What one request became (spec 062), a card as wide as it needs. Closed: its title, a bar with a piece per part, who is
// working, the time so far and about how much is left. Open: the parts as steps, each with who does it, how it stands and its
// time; the one under way lists what it is made of. What waits for the person is always in sight, with its button. A step
// opens beside the chat. Once everything is ready it folds to its title.
import { formatDuration } from "@zorel/i18n"
import { Ban, Check, ChevronRight, Clock, ErrorIcon, Success, Warning, type ZIcon } from "@zorel/icons"
import { AgentFace, Collapse, Pill, spinnerStyles, cx } from "@zorel/ui"
import { useEffect, useState } from "react"
import { time } from "../../agenda/format"
import { inSentence } from "../../tasks/rules"
import { toneOf, useChatCtx } from "../chat-context"
import { m } from "../messages"
import { agentName, joinNames } from "../model/labels"
import { workKey } from "../model/rules"
import { counts, inSteps, isDone, isMoving, leftOf, type Part, shareOf, tookOf, type Work } from "../model/works"
import { AnswerButton } from "./answer-dialog"
import { BARE, RowCard } from "./parts"

const MINUTE = 60_000
/** Whole minutes ("6 min"); seconds only in the first one. */
export const spent = (ms: number) => formatDuration(ms < MINUTE ? Math.max(1000, ms) : Math.round(ms / MINUTE) * MINUTE)

/** Now, a step a minute. */
function useNow(): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), MINUTE)
    return () => clearInterval(id)
  }, [])
  return now
}

/** The time since then, while it goes on. */
export function Elapsed({ since }: { since: number }) {
  return <span className="flex-none">{spent(useNow() - since)}</span>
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

type Tone = "neutral" | "success" | "warning" | "danger"
/** Green works or is done, amber waits for the person, red went wrong; what is only in line has no colour. */
const PART_LOOK: Record<Exclude<Part["state"], "working">, readonly [ZIcon, Tone]> = {
  queued: [Clock, "neutral"], waiting: [Clock, "neutral"], needs: [Warning, "warning"], ready: [Success, "neutral"],
  partial: [Warning, "warning"], blocked: [Ban, "danger"], failed: [ErrorIcon, "danger"], dropped: [Ban, "neutral"]
}
const PILL = "flex-none gap-1.5 pl-2"
const wentWrong = ({ state }: Part) => state === "failed" || state === "blocked"

/** How a part stands, to be seen at a glance: its icon, its colour and the word. What it waits for is `PartState`. */
export function PartPill({ part }: { part: Part }) {
  const { state } = part
  const said = part.wait ? m("partWaits") : stateText(part)
  if (state === "working") return <Pill tone="success" className={PILL}><span className={cx(spinnerStyles, "size-3 border-t-success!")} aria-hidden />{said}</Pill>
  const [Icon, tone] = PART_LOOK[state]
  return <Pill tone={tone} className={PILL}><Icon size={14} aria-hidden className={state === "ready" ? "text-success" : undefined} />{said}</Pill>
}

/** What a step under way is made of: its subtasks, else what counts as done. */
const piecesOf = ({ task, subs }: Part) => (subs.length ? subs.map((x) => ({ id: x.id, text: x.title, done: isDone(x) })) : (task.checks ?? []).map((c) => ({ id: c.text, text: c.text, done: !!c.proof })))

function Step({ part }: { part: Part }) {
  const { agents, actions } = useChatCtx()
  const { task, state, agentIds, approval } = part
  const took = tookOf(part)
  const time = took ? spent(took) : state === "working" ? <Elapsed since={task.createdAt} /> : null
  const pieces = isMoving(part) ? piecesOf(part) : []
  return (
    <li>
      <div className="flex items-center rounded-control hover:bg-hover">
        <button type="button" className={cx(BARE, "flex min-h-11 min-w-0 flex-1 items-center gap-3 px-3 py-1.5")} onClick={() => actions.openPart(task.id)}>
          <AgentFace {...toneOf(agents, task.agentId)} size={24} working={state === "working"} />
          <span className="min-w-0 flex-1">
            <span className={cx("block truncate font-medium", state === "queued" || state === "dropped" ? "text-fg-secondary" : "text-fg")}>{task.title}</span>
            <span className="flex min-w-0 gap-1 text-small leading-small text-fg-muted">
              <span className="truncate">{joinNames(agentIds.map((id) => agentName(agents, id)))}</span>
              {part.wait ? <><span aria-hidden>·</span><PartState part={part} /></> : null}
              {time ? <><span aria-hidden>·</span><span className="flex-none tabular-nums">{time}</span></> : null}
            </span>
          </span>
          {approval ? null : <PartPill part={part} />}
        </button>
        {approval ? <AnswerButton className="mr-3" approval={approval} about={task.title} onPress={() => actions.answer(approval.id)} /> : null}
      </div>
      {pieces.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1 pt-0.5 pr-3 pb-2 pl-12 text-small leading-small text-fg-muted">
          {pieces.map((piece) => (
            <li key={piece.id} className="flex items-start gap-2">
              <span className="grid h-(--leading-small) w-3 flex-none place-items-center" aria-hidden>{piece.done ? <Check size={12} className="text-success" /> : <span className="size-1.5 rounded-full border border-fg-dim" />}</span>
              <span className={cx("min-w-0 wrap-anywhere", !piece.done && "text-fg-secondary")}>{piece.text}{piece.done && <span className="sr-only"> {m("part_ready")}</span>}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

const Steps = ({ parts }: { parts: readonly Part[] }) => <ul className="m-0 flex list-none flex-col p-0 pt-1">{parts.map((part) => <Step key={part.task.id} part={part} />)}</ul>

/** One piece per part that counts, filled by how much of it is proven; past twelve they would be dots, so it is one bar. */
function Bar({ parts, percent }: { parts: readonly Part[]; percent: number }) {
  const pieces = parts.length > 12 ? [{ key: "all", share: percent / 100, moving: false, wrong: false }] : parts.map((p) => ({ key: p.task.id, share: shareOf(p), moving: isMoving(p), wrong: wentWrong(p) }))
  return (
    <div className="flex gap-1" role="progressbar" aria-label={m("workProgress")} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      {pieces.map(({ key, share, moving, wrong }) => (
        <span key={key} className={cx("h-1.5 min-w-0 flex-1 overflow-hidden rounded-full", moving ? "bg-success-soft" : wrong ? "bg-danger-soft" : "bg-control")}>
          <span className={cx("block h-full rounded-full transition-[width] duration-(--dur) motion-reduce:transition-none", moving ? "bg-success" : wrong ? "bg-danger" : "bg-primary")} style={{ width: `${share * 100}%` }} />
        </span>
      ))}
    </div>
  )
}

/** Who is on it now, else what stops it: a question for the person, what went wrong, then what comes next. */
function Who({ parts }: { parts: readonly Part[] }) {
  const { agents } = useChatCtx()
  const ids = [...new Set(parts.filter(isMoving).map((p) => p.task.agentId))]
  if (!ids.length) {
    const next = parts.find((p) => p.approval) ?? parts.find(wentWrong) ?? parts.find((p) => p.state !== "ready" && p.state !== "dropped")
    if (!next) return null
    return (
      <span className="flex min-w-0 items-center gap-2">
        <AgentFace {...toneOf(agents, next.task.agentId)} size={20} />
        <span className="truncate text-fg-secondary">{agentName(agents, next.task.agentId)}</span>
        <PartPill part={next} />
      </span>
    )
  }
  const names = ids.map((id) => agentName(agents, id))
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="flex flex-none gap-1" aria-hidden>{ids.slice(0, 3).map((id) => <AgentFace key={id} {...toneOf(agents, id)} size={20} />)}</span>
      <span className="truncate text-fg-secondary">{ids.length > 3 ? m("workMany", { count: ids.length }) : m(ids.length === 1 ? "workOne" : "workSome", { names: joinNames(names) })}</span>
    </span>
  )
}

function Times({ work }: { work: Work }) {
  const now = useNow()
  const left = leftOf(work, now)
  return <span className="tabular-nums">{spent(now - work.startedAt)}{left ? ` · ${m("workLeft", { time: spent(left) })}` : ""}</span>
}

const CARD = "max-w-130 p-1"
const CHEVRON = "flex-none text-fg-dim transition-transform duration-(--dur-fast) data-[open=true]:rotate-90 motion-reduce:transition-none"

export function WorkCard({ work }: { work: Work }) {
  const { open, actions } = useChatCtx()
  const { title, ready, total, percent, ended } = work
  const parts = inSteps(work.parts)
  // Two keys, so a card opened while it ran folds when it ends.
  const key = ended ? workKey(work.id) : `${workKey(work.id)}-live`
  const shown = open.has(key)
  if (ended) {
    const dropped = total === 0
    return (
      <RowCard as="section" surface aria-label={title} data-work={work.id} className={CARD}>
        <button type="button" className={cx(BARE, "flex w-full items-center gap-3 rounded-control px-3 py-2 hover:bg-hover")} aria-expanded={shown} onClick={() => actions.toggle(key)}>
          <span className="grid size-6 flex-none place-items-center text-fg-muted">{dropped ? null : <Success size={20} aria-hidden className="text-success" />}</span>
          <span className="min-w-0 flex-1">
            <strong className="block truncate text-body leading-body font-semibold">{title}</strong>
            <span className="block text-small leading-small text-fg-muted">{dropped ? m("part_dropped") : m(total === 1 ? "workDoneOne" : "workDone", { count: total, time: spent(work.endedAt - work.startedAt) })}</span>
          </span>
          <ChevronRight size={16} aria-hidden data-open={shown} className={CHEVRON} />
        </button>
        <Collapse open={shown}><Steps parts={parts} /></Collapse>
      </RowCard>
    )
  }
  const fresh = parts.filter((p) => p.isNew).length
  const asking = parts.filter((p) => p.approval)
  return (
    <RowCard as="section" surface aria-label={title} data-work={work.id} className={CARD}>
      <div className="relative flex flex-col gap-2.5 rounded-control px-3 pt-2 pb-2.5 hover:bg-hover">
        <button type="button" className={cx(BARE, "flex items-start gap-3 after:absolute after:inset-0")} aria-expanded={shown} onClick={() => actions.toggle(key)}>
          <span className="min-w-0 flex-1">
            <strong className="block truncate text-body leading-body font-semibold" title={title}>{title}</strong>
            <span className="block text-small leading-small text-fg-muted tabular-nums">{m("workReady", { ready, total })}{fresh ? ` · ${m(fresh === 1 ? "workNewOne" : "workNew", { count: fresh })}` : ""}</span>
          </span>
          <span className="flex h-(--leading-body) flex-none items-center gap-2 font-medium text-fg-secondary tabular-nums"><span aria-hidden>{percent}%</span><ChevronRight size={16} aria-hidden data-open={shown} className={CHEVRON} /></span>
        </button>
        <Bar parts={parts.filter(counts)} percent={percent} />
        <div className="flex min-h-5 flex-wrap items-center justify-between gap-x-4 gap-y-1 text-small leading-small text-fg-muted">
          <Who parts={parts} />
          <Times work={work} />
        </div>
      </div>
      {asking.length > 0 && <Steps parts={asking} />}
      <Collapse open={shown}><Steps parts={parts.filter((p) => !p.approval)} /></Collapse>
    </RowCard>
  )
}
