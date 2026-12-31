// The trace drawn in time: one row per agent (who, its model, why it is here, how long and how much), its steps as blocks on the
// shared axis, in the agent's own colour. Closed, a row packs its steps; open, each step is a line with its whole name. A dashed
// line goes from who asked to who was asked. Resting on a block says its name and time; a press opens all it knows beside it.
import { formatCost, formatDuration, formatStepDuration, t } from "@zorel/i18n"
import { AgentFace, Pill, Popover, SearchField, Tooltip, cx, hueColor } from "@zorel/ui"
import { ArrowRight, ChevronRight, Clock, Close, CommentIcon, DocumentIcon, Minus, Repeat, Terminal, Wrench, type ZIcon } from "@zorel/icons"
import { type CSSProperties, useRef, useState } from "react"
import { Button as AriaButton } from "react-aria-components"
import { toneOf, useChatCtx } from "./chat-context"
import { agentName, modelName } from "./model/labels"
import { linesOf, marksOf, placeOf } from "./model/trace"
import { TraceDetail, whyText } from "./trace-detail"
import type { Trace, TraceRow, TraceTurn } from "./types"

export interface TraceStep {
  row: TraceRow
  title: string
}
/** A turn with the steps to show. */
export interface TraceGroup {
  turn: TraceTurn
  steps: TraceStep[]
}

// Heights are set, not measured: the dashed lines between rows are placed from them.
const HEAD = 56
const LINE = 40
const PACKED = 32
const LABEL = "sticky left-0 z-2 flex w-(--label) flex-none items-center gap-2.5 bg-surface"

const KIND_ICON: Record<TraceRow["kind"], ZIcon> = { model: CommentIcon, estimated: CommentIcon, tool: Wrench, failed: Close, wait: Clock, switch: Repeat, pass: Minus }
const TOOL_ICON: Record<string, ZIcon> = { read: DocumentIcon, edit: DocumentIcon, run: Terminal, delegate: ArrowRight }
const iconOf = ({ row }: TraceStep, turn: TraceTurn) => (row.kind === "tool" && TOOL_ICON[turn.steps.find((s) => s.id === row.stepId)?.kind ?? ""]) || KIND_ICON[row.kind]

const HUE = "border-[color-mix(in_srgb,var(--hue)_38%,transparent)] text-[color-mix(in_srgb,var(--hue)_75%,var(--color-fg))]"
/** A model's call is the fuller tone of its agent, what it used the fainter one; only a failure, a wait and what runs now leave the agent's colour. */
function lookOf({ row }: TraceStep, turn: TraceTurn): string {
  if (row.kind === "failed") return "border-danger bg-danger-soft text-danger"
  if (row.kind === "wait") return "border-warning bg-wait-soft text-warning"
  if (turn.steps.find((s) => s.id === row.stepId)?.status === "running") return "border-success bg-success-soft text-success"
  if (row.kind === "model") return cx(HUE, "bg-[color-mix(in_srgb,var(--hue)_26%,var(--color-bg-surface))]")
  return cx(HUE, "bg-[color-mix(in_srgb,var(--hue)_10%,var(--color-bg-surface))]", row.kind === "estimated" && "border-dashed")
}

const percent = (share: number) => `${share * 100}%`
/** A step has an id only when a tool made it; where it starts tells the others apart. */
const keyOf = ({ row, title }: TraceStep) => row.stepId ?? `${row.kind}:${row.startedAt}:${title}`
const timeOf = ({ row }: TraceStep) => formatStepDuration(Math.max(0, row.endedAt - row.startedAt))

interface BlockProps {
  trace: Trace
  turn: TraceTurn
  step: TraceStep
  top: number
  /** With its name inside, where it fits; without, the line beside it has it. */
  named: boolean
  isOpen: boolean
  onOpen: (step: TraceStep, at: HTMLElement) => void
}

function Block({ trace, turn, step, top, named, isOpen, onOpen }: BlockProps) {
  const { left, width } = placeOf(trace, step.row.startedAt, step.row.endedAt)
  const Icon = iconOf(step, turn)
  const time = timeOf(step)
  return (
    <Tooltip delay={150} text={<span className="flex items-center gap-2"><span className="max-w-72 truncate text-fg">{step.title}</span><span className="tabular-nums">{time}</span></span>}>
      <AriaButton
        aria-label={[step.title, time, step.row.slowest && t("chat.trace.slowest")].filter(Boolean).join(", ")}
        aria-expanded={isOpen}
        onPress={(e) => onOpen(step, e.target as HTMLElement)}
        style={{ top, left: `min(${percent(left)}, 100% - 8px)`, width: percent(width) }}
        className={cx("@container absolute flex h-6 min-w-2 cursor-default items-center rounded-tag border p-0 text-left outline-none transition-[opacity,filter] duration-(--dur-fast) before:absolute before:-inset-x-1 before:-inset-y-1.5 hover:brightness-125 data-[focus-visible]:brightness-125 aria-expanded:brightness-125 motion-reduce:transition-none", lookOf(step, turn), step.row.slowest && "border-warning")}
      >
        {named && (
          <span className="hidden min-w-0 items-center gap-1.5 px-1.5 @min-[1.75rem]:flex">
            <Icon size={14} className="flex-none" aria-hidden />
            <span className="hidden truncate text-label font-medium @min-[5rem]:block">{step.title}</span>
          </span>
        )}
      </AriaButton>
    </Tooltip>
  )
}

interface TraceChartProps {
  trace: Trace
  groups: readonly TraceGroup[]
  query: string
  onQuery: (query: string) => void
}

export function TraceChart({ trace, groups, query, onQuery }: TraceChartProps) {
  const { agents, models } = useChatCtx()
  const name = (id: string | null) => agentName(agents, id)
  const alone = trace.turns.length === 1
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set()) // the turns opened (or closed) by hand
  const [picked, setPicked] = useState<{ turn: TraceTurn; step: TraceStep }>()
  const anchor = useRef<HTMLElement>(null)
  const searching = query.trim() !== ""
  const span = trace.to - trace.from

  let top = 0
  const rows = groups.map((group) => {
    const isOpen = searching || alone !== flipped.has(group.turn.id)
    const lines = isOpen ? [] : linesOf(group.steps.map((s) => s.row), span * 0.02)
    const height = isOpen ? HEAD + group.steps.length * LINE + 8 : Math.max(HEAD, (Math.max(0, ...lines) + 1) * PACKED + 24)
    const row = { ...group, isOpen, lines, height, top }
    top += height
    return row
  })
  const open = (turn: TraceTurn) => (step: TraceStep, at: HTMLElement) => {
    anchor.current = at
    setPicked({ turn, step })
  }

  return (
    <div className="overflow-hidden rounded-block border border-border bg-surface [--label:21rem] phone:[--label:9.5rem]">
      <div className="flex h-11 items-center border-b border-border">
        <div className={cx(LABEL, "pr-3 pl-3")}><SearchField size="sm" fill value={query} onChange={onQuery} label={t("chat.trace.search")} /></div>
        <div className="relative mr-5 h-full min-w-0 flex-1 text-small text-fg-muted tabular-nums">
          {marksOf(span).map((at) => at <= span * 0.96 && <span key={at} className="absolute top-1/2 -translate-y-1/2 pl-2 whitespace-nowrap phone:odd:hidden" style={{ left: percent(at / Math.max(1, span)) }}>{formatStepDuration(at)}</span>)}
        </div>
      </div>
      <div className="max-h-[50vh] overflow-y-auto overscroll-contain">
        <div className="relative">
          <div className="pointer-events-none absolute inset-y-0 right-5 left-(--label)" aria-hidden>
            {marksOf(span).map((at) => <span key={at} className="absolute inset-y-0 w-px bg-border" style={{ left: percent(at / Math.max(1, span)) }} />)}
            {rows.map((row) => {
              const from = rows.find((x) => x.turn.id === row.turn.askedBy)
              if (!from || from.top >= row.top) return null
              const start = from.top + (from.isOpen ? HEAD / 2 : from.height - 12)
              return <span key={row.turn.id} className="absolute border-l border-dashed border-fg-dim after:absolute after:-bottom-px after:-left-[3.5px] after:size-1.5 after:rotate-45 after:border-r after:border-b after:border-fg-dim after:content-['']" style={{ left: percent(placeOf(trace, row.turn.startedAt ?? trace.from, trace.to).left), top: start, height: row.top + 14 - start }} />
            })}
          </div>
          {rows.map(({ turn, steps, isOpen, lines, height }) => {
            const tone = toneOf(agents, turn.agentId)
            const [start, end] = [turn.startedAt ?? trace.from, turn.endedAt ?? trace.at]
            const cost = turn.calls.reduce((sum, c) => sum + (c.cost ?? 0), 0)
            const model = turn.calls.at(-1)?.model
            const why = whyText(turn, name)
            const about = model ? `${modelName(model, models)} · ${why}` : why
            const whole = placeOf(trace, start, end)
            const live = turn.state === "running" || turn.state === "queued"
            return (
              <section key={turn.id} aria-label={name(turn.agentId)} className="relative border-t border-border first:border-t-0" style={{ height, "--hue": hueColor(tone.color, tone.position) } as CSSProperties}>
                <div className="flex" style={{ height: isOpen ? HEAD : height }}>
                  <button type="button" className={cx(LABEL, "cursor-default border-0 px-4 text-left text-fg [font:inherit] hover:bg-raised disabled:hover:bg-surface phone:gap-2 phone:px-3")} aria-expanded={isOpen} disabled={searching} onClick={() => setFlipped((f) => { const next = new Set(f); if (!next.delete(turn.id)) next.add(turn.id); return next })}>
                    <ChevronRight size={16} aria-hidden data-open={isOpen} className="-ml-1 flex-none text-fg-dim transition-transform duration-(--dur-fast) data-[open=true]:rotate-90 motion-reduce:transition-none" />
                    <AgentFace name={tone.name} color={tone.color} position={tone.position} size={24} working={live} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <strong className="truncate text-body leading-body font-medium">{name(turn.agentId)}</strong>
                      <span className="truncate text-small leading-small text-fg-muted" title={about}>{about}</span>
                    </span>
                    <span className="flex flex-none flex-col items-end text-small leading-small text-fg-muted tabular-nums phone:hidden">
                      <span className="text-fg-secondary">{formatDuration(end - start)}</span>
                      {cost > 0 && <span>{formatCost(cost)}</span>}
                    </span>
                  </button>
                  <div className="relative mr-5 min-w-0 flex-1">
                    {isOpen
                      ? <span aria-hidden className={cx("absolute top-1/2 h-1 min-w-1 -translate-y-1/2 rounded-full", live ? "bg-success" : "bg-[color-mix(in_srgb,var(--hue)_45%,transparent)]")} style={{ left: percent(whole.left), width: percent(whole.width) }} />
                      : steps.map((step, i) => <Block key={keyOf(step)} trace={trace} turn={turn} step={step} named top={(height - (Math.max(0, ...lines) + 1) * PACKED) / 2 + 4 + lines[i]! * PACKED} isOpen={!!picked && picked.turn.id === turn.id && keyOf(picked.step) === keyOf(step)} onOpen={open(turn)} />)}
                  </div>
                </div>
                {isOpen && steps.map((step) => {
                  const Icon = iconOf(step, turn)
                  return (
                    <div key={keyOf(step)} className="flex hover:bg-hover" style={{ height: LINE }}>
                      <span className={cx(LABEL, "pr-4 pl-11 text-body-sm text-fg-secondary phone:pr-2 phone:pl-3")}>
                        <Icon size={16} className="flex-none text-fg-muted" aria-hidden />
                        <span className="min-w-0 truncate" title={step.title}>{step.title}</span>
                        {step.row.slowest && <Pill tone="warning" className="flex-none phone:hidden">{t("chat.trace.slowest")}</Pill>}
                        <span className="ml-auto flex-none text-small text-fg-muted tabular-nums phone:hidden">{timeOf(step)}</span>
                      </span>
                      <div className="relative mr-5 min-w-0 flex-1"><Block trace={trace} turn={turn} step={step} named={false} top={(LINE - 24) / 2} isOpen={!!picked && picked.turn.id === turn.id && keyOf(picked.step) === keyOf(step)} onOpen={open(turn)} /></div>
                    </div>
                  )
                })}
              </section>
            )
          })}
        </div>
      </div>
      <Popover anchor={anchor} label={picked?.step.title ?? ""} isOpen={!!picked} onOpenChange={(next) => !next && setPicked(undefined)} placement="bottom start" className="w-86">
        {picked && <div className="p-1.5"><TraceDetail row={picked.step.row} turn={picked.turn} title={picked.step.title} /></div>}
      </Popover>
    </div>
  )
}
