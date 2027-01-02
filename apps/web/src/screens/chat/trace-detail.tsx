// What one step of a trace says of itself: how long, first token, tokens, cost, what it ran, why this agent, the model switch.
import { formatCompact, formatCost, formatStepDuration, t } from "@zorel/i18n"
import { AgentFace, Pill } from "@zorel/ui"
import type { ReactNode } from "react"
import { toneOf, useChatCtx } from "./chat-context"
import { agentName, switchText } from "./model/labels"
import type { TraceRow, TraceTurn } from "./types"

/** Why a turn is in the trace, in words. */
export function whyText({ why, goesOn }: TraceTurn, name: (id: string | null) => string): string {
  if (goesOn) return t("chat.trace.whyGoesOn")
  if (why.kind === "you") return t("chat.trace.whyYou")
  if (why.kind === "fallback") return t("chat.trace.whyLead")
  return why.kind === "router" ? t("chat.trace.whyRouter", { note: why.note }) : t("chat.trace.whyAsked", { name: name(why.agentId) })
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1 border-t border-border pt-3 whitespace-pre-line">
      <h4 className="m-0 text-small leading-small font-normal text-fg-muted">{title}</h4>
      <p className="m-0 text-body-sm">{children}</p>
    </section>
  )
}

export function TraceDetail({ row, turn, title }: { row: TraceRow; turn: TraceTurn; title: string }) {
  const { agents, accounts, models } = useChatCtx()
  const facts: [string, string][] = [[t("chat.trace.duration"), formatStepDuration(Math.max(0, row.endedAt - row.startedAt))]]
  const call = row.call?.data
  if (call) {
    if (call.firstTokenAt !== null) facts.push([t("chat.trace.firstToken"), formatStepDuration(call.firstTokenAt - call.startedAt)])
    facts.push([t("chat.trace.input"), formatCompact(call.inputTokens)])
    if (call.cachedTokens > 0) facts.push([t("chat.trace.cached"), formatCompact(call.cachedTokens)])
    facts.push([t("chat.trace.output"), formatCompact(call.outputTokens)])
    if (call.cost !== null) facts.push([t("chat.trace.cost"), formatCost(call.cost)])
  }
  const step = turn.steps.find((s) => s.id === row.stepId)
  const code = step ? [step.detail, step.output].filter((x) => x.trim() !== "") : []
  const switches = turn.switches.map((sw) => switchText(sw, accounts, models))
  return (
    <div className="flex flex-col gap-3">
      <header className="flex flex-col gap-1.5">
        <span className="flex items-start justify-between gap-3">
          <strong className="min-w-0 text-body leading-body font-semibold text-fg wrap-anywhere">{title}</strong>
          {row.slowest && <Pill tone="warning" className="flex-none">{t("chat.trace.slowest")}</Pill>}
        </span>
        <span className="flex items-center gap-2 text-small text-fg-muted">
          <AgentFace {...toneOf(agents, turn.agentId)} size={18} />
          {agentName(agents, turn.agentId)}{row.call && ` · ${t("chat.trace.callOf", { n: row.call.seq, of: row.call.of })}`}
        </span>
      </header>
      <dl className="m-0 flex flex-col gap-1.5 border-t border-border pt-3 text-body-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-fg-muted">{label}</dt>
            <dd className="m-0 text-fg tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {/* biome-ignore lint/suspicious/noArrayIndexKey: code blocks are an ordered list of strings that can repeat. */}
      {code.map((text, i) => <pre key={i} className="m-0 max-h-40 overflow-y-auto rounded-control bg-code px-3 py-2 font-mono text-small leading-small wrap-anywhere whitespace-pre-wrap text-fg-secondary">{text}</pre>)}
      <Section title={t("chat.trace.why")}>{whyText(turn, (id) => agentName(agents, id))}</Section>
      {switches.length > 0 && <Section title={t("chat.trace.switch")}>{switches.join("\n")}</Section>}
    </div>
  )
}
