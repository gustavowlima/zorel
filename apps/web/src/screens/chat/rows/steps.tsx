// Steps: a run of them as one folded line that opens to each (finished and live), and each step's row.
import { formatDuration, t, type MessageKey } from "@zorel/i18n"
import { Brain, Check, ChevronRight, Clock, Close } from "@zorel/icons"
import { engine } from "../../../engine"
import { useChatCtx } from "../chat-context"
import { joinNames } from "../model/labels"
import type { Step, WorkStep } from "../types"
import { Collapse, cx } from "@zorel/ui"
import { TONE, type Tone } from "../ui"
import { BARE, CodeBox, ENTER, LINK, SHIMMER } from "./parts"

type StepState = "ok" | "failed" | "refused" | "waiting" | "running"

const STATE_OF: Record<string, StepState> = { ok: "ok", error: "failed", refused: "refused", waiting: "waiting", running: "running" }
const FACT: Record<StepState, { text: () => string; tone: Tone } | undefined> = {
  failed: { text: () => t("activity.failedStep"), tone: "danger" },
  refused: { text: () => t("activity.refusedStep"), tone: "warning" },
  waiting: { text: () => t("activity.waiting"), tone: "warning" },
  ok: undefined,
  running: undefined
}

// The step list. The line joining each step to the next is the ::after of every step but the last (the disc is 20px wide: its middle).
const STEPS = "m-0 mt-1 ml-1 flex list-none flex-col p-0"
const STEP = "relative flex items-start gap-3 pt-1.75 pb-2.25 not-last:after:absolute not-last:after:top-7.75 not-last:after:bottom-0.75 not-last:after:left-2.5 not-last:after:w-px not-last:after:-translate-x-1/2 not-last:after:bg-border-strong not-last:after:content-[''] data-[dim=true]:opacity-80"
const STEP_BODY = "flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-small"
const STEP_TITLE = "text-body-sm leading-5 text-fg"
const STEP_HINT = "max-w-full truncate text-fg-dim"
const STEP_FACT = "ml-auto tabular-nums"

/** The round tile on a step's timeline: a check on green, a cross on red, a clock on amber, a spinner while it runs. */
function Disc({ state }: { state: StepState }) {
  const mark = { ok: <Check size={16} />, failed: <Close size={16} />, refused: <Clock size={16} />, waiting: <Clock size={16} />, running: <i className="size-1.5 rounded-full bg-accent animate-[chat-pulse_1.4s_ease-in-out_infinite] motion-reduce:animate-none" /> }[state]
  return (
    <span className="inline-flex size-5 flex-none items-center justify-center rounded-full bg-control data-[state=failed]:bg-danger-soft data-[state=failed]:text-danger data-[state=ok]:bg-success-soft data-[state=ok]:text-success data-[state=refused]:bg-wait-soft data-[state=refused]:text-warning data-[state=running]:bg-accent-faint data-[state=waiting]:bg-wait-soft data-[state=waiting]:text-warning" data-state={state} aria-hidden={state !== "running"}>
      {mark}
    </span>
  )
}

/** What sits on the right of the step: why it stopped, or how long it took (a second or more). */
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
      <ChevronRight size={16} className="flex-none transition-transform duration-(--dur-fast) data-[open=true]:rotate-90" data-open={open} aria-hidden />
      {lead}
      {children}
    </button>
  )
}

function Counts({ failed, refused, took }: { failed: number; refused: number; took?: number | undefined }) {
  return (
    <>
      {failed > 0 ? <span className={TONE.danger}>× {t("activity.errors", { count: failed })}</span> : null}
      {refused > 0 ? <span className={TONE.warning}>· {t("activity.refused", { count: refused })}</span> : null}
      {took !== undefined && took >= 1000 ? <span className={TONE.dim}>· {formatDuration(took)}</span> : null}
    </>
  )
}

/** A finished step: its title in plain words (the command, path or URL beside it), how long it took or that it failed; it opens to the whole command and the start of its output. */
function StoredStep({ stepKey, step }: { stepKey: string; step: Step }) {
  const ctx = useChatCtx()
  if (step.tool === "thought") {
    const words = [step.detail, step.args, step.result].find((w) => w && w.trim() !== "")
    return (
      <li className={STEP}>
        <Disc state="ok" />
        <div className={STEP_BODY}>
          <span className={STEP_TITLE}>{t("activity.thought", { time: formatDuration(step.ms ?? 0) })}</span>
          {words ? <p className="m-0 basis-full text-fg-muted">{words}</p> : null}
        </div>
      </li>
    )
  }
  const title = step.title || ({ run: `$ ${step.args}`, read: `${step.tool} ${step.args}`, search: `${step.tool} ${step.args}`, edit: step.args } as Record<string, string>)[step.tool] || step.tool
  const command = step.tool === "run" ? step.args : (step.detail ?? "")
  // A command is already its own title ("$ …"); the hint adds only what the title lacks.
  const hint = step.detail && step.detail !== title ? step.detail : undefined
  const state = STATE_OF[step.status] ?? "ok"
  const canOpen = command !== "" || step.result !== ""
  const open = ctx.open.has(stepKey)
  const allKey = `${stepKey}#all`
  const showingAll = ctx.open.has(allKey)
  const lines = step.result.split("\n")
  const result = showingAll ? step.result : lines.slice(0, 3).join("\n")
  const f = fact(state, step.ms)
  const bodyId = `${stepKey}-body`
  return (
    <li className={STEP} data-dim={state === "failed" || state === "refused"}>
      <Disc state={state} />
      <div className={STEP_BODY}>
        {canOpen ? (
          <button type="button" className={cx(STEP_TITLE, BARE)} aria-expanded={open} aria-controls={bodyId} onClick={() => ctx.actions.toggle(stepKey)}>
            {title}
          </button>
        ) : (
          <span className={cx(STEP_TITLE, state === "running" && SHIMMER)}>{title}</span>
        )}
        {hint ? <span className={STEP_HINT}>{hint}</span> : null}
        {f ? <span className={cx(STEP_FACT, TONE[f.tone])}>{f.text}</span> : null}
        <Collapse open={open} className="basis-full">
          <div id={bodyId} className="flex flex-col gap-1.5">
            {command === "" && step.tool !== "run" && step.args !== "" ? <CodeBox text={step.args} /> : null}
            {command !== "" ? <CodeBox text={command} /> : null}
            {result !== "" ? <CodeBox text={result} tone="muted" /> : null}
            {lines.length > 3 ? (
              <button type="button" className={LINK} onClick={() => ctx.actions.toggle(allKey)}>
                {showingAll ? t("activity.showLess") : t("activity.showAll")}
              </button>
            ) : null}
          </div>
        </Collapse>
      </div>
    </li>
  )
}

/** One folded line of work ("Read 2 files and ran 3 commands · 1 failed · 12s") that opens to its steps. */
export function Activity({ groupKey, steps, took, openByDefault = false }: { groupKey: string; steps: ReadonlyArray<Step>; took: number | undefined; openByDefault?: boolean }) {
  const ctx = useChatCtx()
  const { summary, text } = summaryLine(steps.map((s) => ({ kind: s.tool, status: s.status, title: s.title ?? "", detail: s.detail || s.args, files: s.tool === "edit" ? s.args.split(", ").filter(Boolean) : [] })))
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
  const { summary, text } = summaryLine(steps.map((s) => ({ kind: s.kind, status: s.status === "error" || s.status === "refused" ? s.status : "ok", title: s.title, detail: s.detail || s.title, files: s.files })))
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
          {steps.map((s) => {
            const state = STATE_OF[s.status] ?? "ok"
            const f = fact(state, s.durationMs)
            return (
              <li key={s.id} className={cx(STEP, ENTER)} data-dim={state === "failed" || state === "refused"}>
                <Disc state={state} />
                <div className={STEP_BODY}>
                  <span className={cx(STEP_TITLE, state === "running" && SHIMMER)}>{s.title}</span>
                  {s.detail && s.detail !== s.title ? <span className={STEP_HINT}>{s.detail}</span> : null}
                  {f ? <span className={cx(STEP_FACT, TONE[f.tone])}>{f.text}</span> : null}
                </div>
              </li>
            )
          })}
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
