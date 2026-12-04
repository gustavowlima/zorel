// Steps: a run of them as one folded line that opens to each (finished and live), and each step's row.
import { formatDuration, t, type MessageKey } from "@zorel/i18n"
import { Brain, Check, ChevronRight, Clock, X } from "lucide-react"
import { engine } from "../../../engine"
import { useChatCtx } from "../chat-context"
import { joinNames } from "../model/labels"
import type { Step, WorkStep } from "../types"
import { Collapse } from "@zorel/ui"

type StepState = "ok" | "failed" | "refused" | "waiting" | "running"

const STATE_OF: Record<string, StepState> = { ok: "ok", error: "failed", refused: "refused", waiting: "waiting", running: "running" }
const FACT: Record<StepState, { text: () => string; tone: string } | undefined> = {
  failed: { text: () => t("activity.failedStep"), tone: "danger" },
  refused: { text: () => t("activity.refusedStep"), tone: "warning" },
  waiting: { text: () => t("activity.waiting"), tone: "warning" },
  ok: undefined,
  running: undefined
}

/** The round tile on a step's timeline: a check on green, a cross on red, a clock on amber, a spinner while it runs. */
function Disc({ state }: { state: StepState }) {
  const mark = { ok: <Check size={13} strokeWidth={1.6} />, failed: <X size={13} strokeWidth={1.6} />, refused: <Clock size={13} strokeWidth={1.6} />, waiting: <Clock size={13} strokeWidth={1.6} />, running: <i className="chat-pulse" /> }[state]
  return (
    <span className="chat-disc" data-state={state} aria-hidden={state !== "running"}>
      {mark}
    </span>
  )
}

/** What sits on the right of the step: why it stopped, or how long it took (a second or more). */
function fact(state: StepState, ms: number | null | undefined) {
  const named = FACT[state]
  if (named) return { text: named.text(), tone: named.tone }
  return ms !== null && ms !== undefined && ms >= 1000 ? { text: formatDuration(ms), tone: "dim" } : undefined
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
    <button type="button" className="chat-fold-head" aria-expanded={open} aria-controls={id} onClick={onToggle}>
      <ChevronRight size={13} strokeWidth={1.6} className="chat-chevron" data-open={open} aria-hidden />
      {lead}
      {children}
    </button>
  )
}

function Counts({ failed, refused, took }: { failed: number; refused: number; took?: number | undefined }) {
  return (
    <>
      {failed > 0 ? <span className="chat-tone-danger">× {t("activity.errors", { count: failed })}</span> : null}
      {refused > 0 ? <span className="chat-tone-warning">· {t("activity.refused", { count: refused })}</span> : null}
      {took !== undefined && took >= 1000 ? <span className="chat-tone-dim">· {formatDuration(took)}</span> : null}
    </>
  )
}

const CodeBox = ({ text, tone }: { text: string; tone?: "muted" }) => <pre className="chat-codebox" data-tone={tone}>{text}</pre>

/** A finished step: its title in plain words (the command, path or URL beside it), how long it took or that it failed; it opens to the whole command and the start of its output. */
function StoredStep({ stepKey, step }: { stepKey: string; step: Step }) {
  const ctx = useChatCtx()
  if (step.tool === "thought") {
    const words = [step.detail, step.args, step.result].find((w) => w && w.trim() !== "")
    return (
      <li className="chat-step">
        <Disc state="ok" />
        <div className="chat-step-body">
          <span className="chat-step-title">{t("activity.thought", { time: formatDuration(step.ms ?? 0) })}</span>
          {words ? <p className="chat-step-words">{words}</p> : null}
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
    <li className="chat-step" data-dim={state === "failed" || state === "refused"}>
      <Disc state={state} />
      <div className="chat-step-body">
        {canOpen ? (
          <button type="button" className="chat-step-title chat-step-button" aria-expanded={open} aria-controls={bodyId} onClick={() => ctx.actions.toggle(stepKey)}>
            {title}
          </button>
        ) : (
          <span className={`chat-step-title${state === "running" ? " chat-shimmer" : ""}`}>{title}</span>
        )}
        {hint ? <span className="chat-step-hint">{hint}</span> : null}
        {f ? <span className={`chat-step-fact chat-tone-${f.tone}`}>{f.text}</span> : null}
        <Collapse open={open}>
          <div id={bodyId} className="chat-step-open">
            {command === "" && step.tool !== "run" && step.args !== "" ? <CodeBox text={step.args} /> : null}
            {command !== "" ? <CodeBox text={command} /> : null}
            {result !== "" ? <CodeBox text={result} tone="muted" /> : null}
            {lines.length > 3 ? (
              <button type="button" className="chat-link" onClick={() => ctx.actions.toggle(allKey)}>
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
    <div className="chat-fold">
      <Head id={`${groupKey}-steps`} open={open} onToggle={() => ctx.actions.toggle(toggleKey)}>
        <span className="chat-fold-text">{text}</span>
        <Counts failed={summary.failed} refused={summary.refused} took={took} />
      </Head>
      <Collapse open={open}>
        <ul id={`${groupKey}-steps`} className="chat-steps">
          {shown.map((step, n) => (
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
  const lead = working?.status === "waiting" ? <Clock size={13} strokeWidth={1.6} className="chat-tone-warning" aria-hidden /> : undefined
  const running = working?.status === "running"
  return (
    <div className="chat-fold">
      <Head id={`${groupKey}-live`} open={open} lead={lead} onToggle={() => ctx.actions.toggle(`${groupKey}-toggled`)}>
        <span className={`chat-fold-text${running ? " chat-shimmer" : ""}`}>{text}</span>
        <Counts failed={summary.failed} refused={summary.refused} />
      </Head>
      <Collapse open={open}>
        <ul id={`${groupKey}-live`} className="chat-steps">
          {steps.map((s) => {
            const state = STATE_OF[s.status] ?? "ok"
            const f = fact(state, s.durationMs)
            return (
              <li key={s.id} className="chat-step chat-enter" data-dim={state === "failed" || state === "refused"}>
                <Disc state={state} />
                <div className="chat-step-body">
                  <span className={`chat-step-title${state === "running" ? " chat-shimmer" : ""}`}>{s.title}</span>
                  {s.detail && s.detail !== s.title ? <span className="chat-step-hint">{s.detail}</span> : null}
                  {f ? <span className={`chat-step-fact chat-tone-${f.tone}`}>{f.text}</span> : null}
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
    <div className="chat-thought">
      <Brain size={13} strokeWidth={1.6} aria-hidden />
      {t("activity.thought", { time: formatDuration(took) })}
    </div>
  )
}
