// The work inside a reply: one quiet line ("Worked for 2 min", or what the agent does now) that opens a thread of thoughts
// and actions beside a thin line. An action says its result at its right and opens in place to what it ran and printed.
import { formatDuration, t } from "@zorel/i18n"
import { STEP_CUT } from "@zorel/client"
import { ChevronRight } from "@zorel/icons"
import type { ReactNode } from "react"
import { Collapse, cx } from "@zorel/ui"
import { useChatCtx } from "../chat-context"
import { m } from "../messages"
import { agentStep, type Cut } from "../model/rules"
import { Markdown } from "../markdown"
import { isAside, testCounts } from "../model/thread"
import type { Message, Step, WorkStep } from "../types"
import { TONE, type Tone } from "../ui"
import { AskedCard } from "./asked-card"
import { BARE, CodeBox, ENTER, LINK } from "./parts"
import { DecidedCard } from "./request-card"

type StepState = "ok" | "failed" | "refused" | "cut" | "waiting" | "running"

const STATE_OF: Record<string, StepState> = { ok: "ok", error: "failed", refused: "refused", waiting: "waiting", running: "running" }
const stateOf = (status: string, output: string): StepState => (output.startsWith(STEP_CUT) ? "cut" : STATE_OF[status] ?? "ok")

interface Result {
  text: string
  tone: Tone
}
const STOPPED: Partial<Record<StepState, () => Result>> = {
  failed: () => ({ text: t("activity.failedStep"), tone: "danger" }),
  refused: () => ({ text: t("activity.refusedStep"), tone: "muted" }),
  cut: () => ({ text: t("activity.cutStep"), tone: "muted" }),
  waiting: () => ({ text: t("activity.waiting"), tone: "warning" })
}

type Delta = ReadonlyArray<{ added: number; removed: number }>

/** What stands at an action's right: why it stopped, what its tests said, or the lines it added and took out. */
function resultOf(state: StepState, command: string, output: string, changes: Delta): Result | undefined {
  const tests = state === "ok" || state === "failed" ? testCounts(command, output) : {}
  if (tests.failed) return { text: t("activity.errors", { count: tests.failed }), tone: "danger" }
  const stopped = STOPPED[state]?.()
  if (stopped) return stopped
  if (tests.passed) return { text: m(tests.passed === 1 ? "passedOne" : "passed", { count: tests.passed }), tone: "muted" }
  if (changes.length === 0) return undefined
  const sum = (key: "added" | "removed") => changes.reduce((total, c) => total + c[key], 0)
  return { text: `+${sum("added")} −${sum("removed")}`, tone: "muted" }
}

const ROW = "flex min-h-8 w-full items-center gap-2.5 text-body-sm leading-5"
/** The one step happening now: a green dot on the thread's line. */
const NOW = "before:absolute before:top-[12.5px] touch:before:top-[18.5px] before:-left-6 before:size-1.75 before:rounded-full before:bg-success before:ring-4 before:ring-canvas before:content-[''] motion-safe:before:animate-[chat-pulse_1.6s_ease-in-out_infinite]"

/** One action in the thread. `children` is what it ran or read; with it the row opens. */
function StepRow({ stepKey, title, result, ms, current = false, className, children }: { stepKey: string; title: string; result?: Result | undefined; ms?: number | null | undefined; current?: boolean; className?: string; children?: ReactNode }) {
  const ctx = useChatCtx()
  const open = ctx.open.has(stepKey)
  const bodyId = `${stepKey}-body`
  // The engines name a command without a description in English.
  const words = title === "Run a command" ? m("stepRun") : title
  const end = result ? <span className={cx("flex-none text-small tabular-nums", TONE[result.tone])}>{result.text}</span> : null
  return (
    <li className={cx("relative", current && NOW, className)} data-current={current || undefined}>
      {children ? (
        <button type="button" className={cx(BARE, ROW, "group/step touch:min-h-11")} aria-expanded={open} aria-controls={bodyId} onClick={() => ctx.actions.toggle(stepKey)}>
          <span className="min-w-0 flex-1 truncate text-fg">{words}</span>
          {end}
          <ChevronRight size={16} aria-hidden className="flex-none text-fg-dim transition-[rotate,color] duration-(--dur-fast) group-hover/step:text-fg group-aria-expanded/step:rotate-90 motion-reduce:transition-none" />
        </button>
      ) : (
        <div className={ROW}>
          <span className="min-w-0 flex-1 text-fg wrap-anywhere">{words}</span>
          {end}
        </div>
      )}
      {children ? (
        <Collapse open={open}>
          <div id={bodyId} className="flex flex-col gap-1.5 pt-0.5 pb-2.5">
            {children}
            {ms !== null && ms !== undefined && ms >= 1000 ? <span className="text-small text-fg-muted">{m("took", { time: formatDuration(ms) })}</span> : null}
          </div>
        </Collapse>
      ) : null}
    </li>
  )
}

/** A thought, or a remark made on the way: muted words in the thread. */
export function Aside({ children }: { children: ReactNode }) {
  return <li className="max-w-140 py-1.25 text-body-sm leading-[22px] text-fg-muted wrap-anywhere">{children}</li>
}

/** A command or output in an open step: its first lines, and the rest behind "Show all". */
function Output({ stepKey, text }: { stepKey: string; text: string }) {
  const ctx = useChatCtx()
  const allKey = `${stepKey}#all`
  const all = ctx.open.has(allKey)
  const lines = text.split("\n")
  return (
    <>
      <CodeBox text={all ? text : lines.slice(0, 8).join("\n")} tone="muted" />
      {lines.length > 8 ? (
        <button type="button" className={LINK} onClick={() => ctx.actions.toggle(allKey)}>
          {all ? t("activity.showLess") : t("activity.showAll")}
        </button>
      ) : null}
    </>
  )
}

/** A finished step of a saved reply. `changes`: what the turn changed in the files this step alone edited. */
export function SavedStep({ stepKey, step, changes }: { stepKey: string; step: Step; changes: Delta }) {
  // What it made is the title: the rest of its record is ids for the model.
  const agents = agentStep(step)
  if (agents) return <StepRow stepKey={stepKey} title={agents} result={resultOf(stateOf(step.status, step.result), "", "", [])} />
  const title = step.title || ({ run: `$ ${step.args}`, read: `${step.tool} ${step.args}`, search: `${step.tool} ${step.args}`, edit: step.args } as Record<string, string>)[step.tool] || step.tool
  const command = step.tool === "run" ? step.args : (step.detail ?? "")
  const given = command || step.args
  return (
    <StepRow stepKey={stepKey} title={title} ms={step.ms} result={resultOf(stateOf(step.status, step.result), `${command} ${step.title ?? ""}`, step.result, changes)}>
      {given !== "" || step.result !== "" ? (
        <>
          {given !== "" ? <CodeBox text={given} /> : null}
          {step.result !== "" ? <Output stepKey={stepKey} text={step.result} /> : null}
        </>
      ) : null}
    </StepRow>
  )
}

/** A step of the reply being written. */
export function LiveStep({ stepKey, step, current }: { stepKey: string; step: WorkStep; current: boolean }) {
  const agents = agentStep(step)
  const state = stateOf(step.status, step.output)
  const detail = !agents && step.detail && step.detail !== step.title ? step.detail : ""
  const output = !agents && !step.output.startsWith(STEP_CUT) ? step.output : ""
  return (
    <StepRow stepKey={stepKey} className={ENTER} current={current} title={agents ?? step.title} ms={step.durationMs} result={resultOf(state, `${step.detail} ${step.title}`, step.output, step.changes)}>
      {detail || output ? (
        <>
          {detail ? <CodeBox text={detail} /> : null}
          {output ? <Output stepKey={stepKey} text={output} /> : null}
        </>
      ) : null}
    </StepRow>
  )
}

/** What a turn changed in the files that `step` alone edited (a saved step keeps no counts of its own). */
export function changesOf(step: Step, steps: ReadonlyArray<Step>, changes: Message["changes"]): Delta {
  if (step.tool !== "edit") return []
  const edits = (s: Step, path: string) => s.tool === "edit" && s.args.split(", ").some((file) => file !== "" && (file === path || file.endsWith(`/${path}`)))
  return changes.filter((c) => edits(step, c.path) && steps.filter((s) => edits(s, c.path)).length === 1)
}

const LABEL_TONE = { quiet: "text-fg-muted hover:text-fg", now: "text-fg", waiting: "text-warning" } as const

/** The reply's one line of work and, opened, its thread (`children`; without any the line is only words). Whether it is open
 *  lives in the chat under the turn, so it stays folded when the turn ends unless the person opened it. */
export function Work({ threadKey, label, look = "quiet", children }: { threadKey: string; label: ReactNode; look?: keyof typeof LABEL_TONE; children?: ReactNode }) {
  const ctx = useChatCtx()
  const open = ctx.open.has(threadKey)
  const id = `${threadKey}-steps`
  const line = cx("flex min-h-7 max-w-full items-center gap-1 self-start text-body leading-body", LABEL_TONE[look])
  if (!children) return <div className={line}>{label}</div>
  return (
    <div className="flex min-w-0 flex-col">
      <button type="button" className={cx(BARE, line, "relative touch:after:absolute touch:after:-inset-y-2 touch:after:inset-x-0")} aria-expanded={open} aria-controls={id} onClick={() => ctx.actions.toggle(threadKey)}>
        {label}
        <ChevronRight size={16} aria-hidden data-open={open} className="flex-none text-fg-dim transition-[rotate] duration-(--dur-fast) data-[open=true]:rotate-90 motion-reduce:transition-none" />
      </button>
      <Collapse open={open}>
        <ol id={id} className="m-0 mt-1.5 mb-1 ml-0.75 flex list-none flex-col border-l border-border-strong p-0 pl-5">
          {children}
        </ol>
      </Collapse>
    </div>
  )
}

/** A reply's pieces, told apart: what belongs to the thread of work (actions, and the short remarks made between them) and
 *  what stays in the reply (the answer, and what you answered on the way), each in the order it happened. */
export function layOut<S extends Step | WorkStep>({ id, pieces, cut, step, loose }: {
  id: string
  pieces: ReadonlyArray<{ kind: "text"; text: string } | { kind: "steps"; steps: ReadonlyArray<S> }>
  cut: (steps: ReadonlyArray<S>) => Cut<S>[]
  /** An action's rows in the thread. */
  step: (step: S) => ReactNode
  /** The answers no step holds: after the last run of steps. */
  loose: ReactNode
}): { thread: ReactNode[]; body: ReactNode[] } {
  const thread: ReactNode[] = []
  const body: ReactNode[] = []
  const lastText = pieces.findLastIndex((p) => p.kind === "text")
  const lastSteps = pieces.findLastIndex((p) => p.kind === "steps")
  if (lastSteps < 0) body.push(loose)
  let texts = 0
  pieces.forEach((piece, n) => {
    if (piece.kind === "text") {
      const key = `${id}-t${texts++}`
      const words = <Markdown key={key} text={piece.text} />
      if (n < lastText && isAside(piece.text)) thread.push(<Aside key={key}>{words}</Aside>)
      else body.push(words)
      return
    }
    for (const part of cut(piece.steps)) {
      if (part.kind === "decided") body.push(<DecidedCard key={part.items[0]!.receipt.approval.id} items={part.items} />)
      else if (part.kind === "asked") body.push(<AskedCard key={part.asked.id} asked={part.asked} />)
      else thread.push(...part.steps.map(step))
    }
    if (n === lastSteps) body.push(loose)
  })
  return { thread, body }
}
