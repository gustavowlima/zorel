// Steps: a run of them as one folded line that opens to each (finished and live), and each step's row.
import { formatDuration, t, type MessageKey } from "@zorel/i18n"
import { STEP_CUT } from "@zorel/client"
import { Brain, Check, ChevronRight, Clock, Close, Pause } from "@zorel/icons"
import type { ReactNode } from "react"
import { engine } from "../../../engine"
import { useChatCtx } from "../chat-context"
import { joinNames } from "../model/labels"
import { agentStep } from "../model/rules"
import type { Step, WorkStep } from "../types"
import { Collapse, cx } from "@zorel/ui"
import { TONE, type Tone } from "../ui"
import { m } from "../messages"
import { BARE, CodeBox, ENTER, LINK, SHIMMER } from "./parts"

type StepState = "ok" | "failed" | "refused" | "cut" | "waiting" | "running"

const STATE_OF: Record<string, StepState> = { ok: "ok", error: "failed", refused: "refused", waiting: "waiting", running: "running" }
const stateOf = (status: string, output: string): StepState => (output.startsWith(STEP_CUT) ? "cut" : STATE_OF[status] ?? "ok")
const FACT: Record<StepState, { text: () => string; tone: Tone } | undefined> = {
  failed: { text: () => t("activity.failedStep"), tone: "danger" },
  refused: { text: () => t("activity.refusedStep"), tone: "warning" },
  cut: { text: () => t("activity.cutStep"), tone: "dim" },
  waiting: { text: () => t("activity.waiting"), tone: "warning" },
  ok: undefined,
  running: undefined
}

// The step list. The line joining each step to the next is the ::after of every step but the last (the disc is 20px wide: its middle).
const STEPS = "m-0 mt-1 flex list-none flex-col p-0"
const STEP = "relative flex items-start gap-2 py-2 not-last:after:absolute not-last:after:top-8 not-last:after:-bottom-1 not-last:after:left-2.5 not-last:after:w-px not-last:after:-translate-x-1/2 not-last:after:bg-border-strong not-last:after:content-['']"
const STEP_TITLE = "text-body-sm leading-5 phone:leading-body text-fg"
const STEP_FACT = "flex-none leading-5 phone:leading-body tabular-nums"

/** The round tile on a step's timeline: a check on green, a cross on red, a clock on amber, a spinner while it runs. */
function Disc({ state }: { state: StepState }) {
  const mark = { ok: <Check size={16} />, failed: <Close size={16} />, refused: <Clock size={16} />, cut: <Pause size={16} />, waiting: <Clock size={16} />, running: <i className="size-1.5 rounded-full bg-accent animate-[chat-pulse_1.4s_ease-in-out_infinite] motion-reduce:animate-none" /> }[state]
  return (
    <span className="inline-flex size-5 flex-none items-center justify-center rounded-full bg-control data-[state=cut]:text-fg-muted data-[state=failed]:bg-danger-soft data-[state=failed]:text-danger data-[state=ok]:bg-success-soft data-[state=ok]:text-success data-[state=refused]:bg-wait-soft data-[state=refused]:text-warning data-[state=running]:bg-accent-faint data-[state=waiting]:bg-wait-soft data-[state=waiting]:text-warning" data-state={state} aria-hidden={state !== "running"}>
      {mark}
    </span>
  )
}

/** What follows the step's title: why it stopped, or how long it took (a second or more). */
function fact(state: StepState, ms: number | null | undefined) {
  const named = FACT[state]
  if (named) return { text: named.text(), tone: named.tone }
  return ms !== null && ms !== undefined && ms >= 1000 ? { text: formatDuration(ms), tone: "dim" as const } : undefined
}

/** "Read 2 files and ran 3 commands", in the interface language. */
export function sentence(parts: ReadonlyArray<{ kind: string; count: number }>): string {
  const text = joinNames(parts.map((part) => t(`activity.did.${part.kind}` as MessageKey, { count: part.count })))
  return text.charAt(0).toUpperCase() + text.slice(1)
}

interface SummaryInput {
  kind: string
  status: string
  title: string
  detail: string
  files: ReadonlyArray<string>
}
const summaryLine = (steps: ReadonlyArray<SummaryInput>) => {
  const summary = engine.chats.logic.summarize(steps)
  return { summary, text: sentence(summary.parts) }
}

function Head({ id, open, onToggle, lead, children }: { id: string; open: boolean; onToggle: () => void; lead?: React.ReactNode; children: React.ReactNode }) {
  return (
    <button type="button" className={cx(BARE, "inline-flex min-h-(--control-h-xs) max-w-full -ml-1.5 items-center gap-2 self-start rounded-control pr-2.5 pl-1.5 text-body-xs leading-small text-fg-muted transition-[background-color,color] duration-(--dur-fast) hover:bg-hover hover:text-fg-secondary motion-reduce:transition-none")} aria-expanded={open} aria-controls={id} onClick={onToggle}>
      <ChevronRight size={16} className="mx-0.5 flex-none transition-transform duration-(--dur-fast) data-[open=true]:rotate-90" data-open={open} aria-hidden />
      {lead}
      {children}
    </button>
  )
}

function Counts({ failed, refused, took }: { failed: number; refused: number; took?: number | undefined }) {
  return (
    <span className="flex flex-none items-center gap-2 whitespace-nowrap">
      {failed > 0 ? <span className={TONE.danger}>× {t("activity.errors", { count: failed })}</span> : null}
      {refused > 0 ? <span className={TONE.warning}>· {t("activity.refused", { count: refused })}</span> : null}
      {took !== undefined && took >= 1000 ? <span className={TONE.dim}>· {formatDuration(took)}</span> : null}
    </span>
  )
}

/** A step's row, finished or live: its title in plain words and, after it, how long it took or that it failed. What it ran or read (`children`) shows only when the row is pressed. */
function StepRow({ stepKey, state, title, ms, className, children }: { stepKey: string; state: StepState; title: string; ms?: number | null | undefined; className?: string; children?: ReactNode }) {
  const ctx = useChatCtx()
  const open = ctx.open.has(stepKey)
  const bodyId = `${stepKey}-body`
  const f = fact(state, ms)
  // The engines name a command without a description in English.
  const words = <span className={cx(STEP_TITLE, "truncate", state === "running" && SHIMMER)}>{title === "Run a command" ? m("stepRun") : title}</span>
  const end = f ? <span className={cx(STEP_FACT, TONE[f.tone])}>{f.text}</span> : null
  return (
    <li className={cx(STEP, className)}>
      <Disc state={state} />
      <div className="flex min-w-0 flex-1 flex-col text-small">
        {children ? (
          <button type="button" className={cx(BARE, "group/step flex w-full items-center gap-2 rounded-control text-left")} aria-expanded={open} aria-controls={bodyId} onClick={() => ctx.actions.toggle(stepKey)}>
            {words}
            {end}
            <ChevronRight size={16} aria-hidden className="flex-none text-fg-dim transition-[transform,color] duration-(--dur-fast) group-hover/step:text-fg group-focus-visible/step:text-fg group-aria-expanded/step:rotate-90 motion-reduce:transition-none" />
          </button>
        ) : (
          <div className="flex items-center gap-2">{words}{end}</div>
        )}
        {children ? (
          <Collapse open={open}>
            <div id={bodyId} className="flex flex-col gap-1.5 pt-1.5">
              {children}
            </div>
          </Collapse>
        ) : null}
      </div>
    </li>
  )
}

/** A finished step; it opens to the whole command and the start of its output. */
function StoredStep({ stepKey, step }: { stepKey: string; step: Step }) {
  const ctx = useChatCtx()
  if (step.tool === "thought") {
    const words = [step.detail, step.args, step.result].find((w) => w && w.trim() !== "")
    return (
      <StepRow stepKey={stepKey} state="ok" title={t("activity.thought", { time: formatDuration(step.ms ?? 0) })}>
        {words ? <p className="m-0 text-fg-muted">{words}</p> : null}
      </StepRow>
    )
  }
  // What it made is the title: the rest of its record is ids for the model.
  const agents = agentStep(step)
  if (agents) return <StepRow stepKey={stepKey} state={stateOf(step.status, step.result)} title={agents} />
  const title = step.title || ({ run: `$ ${step.args}`, read: `${step.tool} ${step.args}`, search: `${step.tool} ${step.args}`, edit: step.args } as Record<string, string>)[step.tool] || step.tool
  const command = step.tool === "run" ? step.args : (step.detail ?? "")
  const allKey = `${stepKey}#all`
  const showingAll = ctx.open.has(allKey)
  const lines = step.result.split("\n")
  const result = showingAll ? step.result : lines.slice(0, 3).join("\n")
  return (
    <StepRow stepKey={stepKey} state={stateOf(step.status, step.result)} title={title} ms={step.ms}>
      {command !== "" || step.args !== "" || step.result !== "" ? (
        <>
          {command === "" && step.args !== "" ? <CodeBox text={step.args} /> : null}
          {command !== "" ? <CodeBox text={command} /> : null}
          {result !== "" ? <CodeBox text={result} tone="muted" /> : null}
          {lines.length > 3 ? (
            <button type="button" className={LINK} onClick={() => ctx.actions.toggle(allKey)}>
              {showingAll ? t("activity.showLess") : t("activity.showAll")}
            </button>
          ) : null}
        </>
      ) : null}
    </StepRow>
  )
}

/** One folded line of work ("Read 2 files and ran 3 commands · 1 failed · 12s") that opens to its steps. */
export function Activity({ groupKey, steps, took, openByDefault = false }: { groupKey: string; steps: ReadonlyArray<Step>; took: number | undefined; openByDefault?: boolean }) {
  const ctx = useChatCtx()
  const { summary, text } = summaryLine(steps.map((s) => ({ kind: s.tool, status: s.result.startsWith(STEP_CUT) ? "ok" : s.status, title: s.title ?? "", detail: s.detail || s.args, files: s.tool === "edit" ? s.args.split(", ").filter(Boolean) : [] })))
  // Open by default, the toggle then closes it (the live group's rule); folded by default, the toggle opens it.
  const toggleKey = openByDefault ? `${groupKey}-toggled` : groupKey
  const open = openByDefault ? !ctx.open.has(toggleKey) : ctx.open.has(toggleKey)
  const shown = steps.filter((s) => s.tool !== "thought" || (s.ms ?? 0) >= 1000)
  return (
    <div className="flex flex-col">
      <Head id={`${groupKey}-steps`} open={open} onToggle={() => ctx.actions.toggle(toggleKey)}>
        <span className="truncate">{text}</span>
        <Counts failed={summary.failed} refused={summary.refused} took={took} />
      </Head>
      <Collapse open={open}>
        <ul id={`${groupKey}-steps`} className={STEPS}>
          {shown.map((step, n) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: stored steps are an ordered list with no id; the key already includes the group.
            <StoredStep key={n} stepKey={`${groupKey}-${n}`} step={step} />
          ))}
        </ul>
      </Collapse>
    </div>
  )
}

/** One run of a live turn's steps: its summary (a spinner while one runs, the clock while one waits for you) and, open by default, its steps as they come. */
export function LiveGroup({ groupKey, steps, foldedByDefault = false }: { groupKey: string; steps: ReadonlyArray<WorkStep>; foldedByDefault?: boolean }) {
  const ctx = useChatCtx()
  const { summary, text } = summaryLine(steps.map((s) => ({ kind: s.kind, status: (s.status === "error" || s.status === "refused") && !s.output.startsWith(STEP_CUT) ? s.status : "ok", title: s.title, detail: s.detail || s.title, files: s.files })))
  const toggled = ctx.open.has(`${groupKey}-toggled`)
  const open = foldedByDefault ? toggled : !toggled
  const working = steps.find((s) => s.status === "running" || s.status === "waiting")
  const lead = working?.status === "waiting" ? <Clock size={16} className={TONE.warning} aria-hidden /> : undefined
  const running = working?.status === "running"
  return (
    <div className="flex flex-col">
      <Head id={`${groupKey}-live`} open={open} lead={lead} onToggle={() => ctx.actions.toggle(`${groupKey}-toggled`)}>
        <span className={cx("truncate", running && SHIMMER)}>{text}</span>
        <Counts failed={summary.failed} refused={summary.refused} />
      </Head>
      <Collapse open={open}>
        <ul id={`${groupKey}-live`} className={STEPS}>
          {steps.map((s) => (
            <StepRow key={s.id} stepKey={`${groupKey}-${s.id}`} className={ENTER} state={stateOf(s.status, s.output)} title={agentStep(s) ?? s.title} ms={s.durationMs}>
              {s.detail && s.detail !== s.title && !agentStep(s) ? <CodeBox text={s.detail} /> : null}
            </StepRow>
          ))}
        </ul>
      </Collapse>
    </div>
  )
}

/** A live reply's finished thinking: how long. */
export function ThoughtLine({ took }: { took: number }) {
  return (
    <div className="flex min-h-(--control-h-sm) items-center gap-2 text-small text-fg-muted">
      <Brain size={16} aria-hidden />
      {t("activity.thought", { time: formatDuration(took) })}
    </div>
  )
}
