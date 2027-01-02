// One part of the team, open beside the map (on a phone, a sheet over its foot): what was asked and by whom, then what matters for
// how it stands: what it asks the person, what it does now, what it delivered and what shows it, or why it failed.
import { report } from "@zorel/client"
import { formatCompact, formatCost, t } from "@zorel/i18n"
import { ArrowRight, Close, Success, ChevronRight } from "@zorel/icons"
import { AgentFace, Button, Collapse, cx, IconButton, SidePanel, useDragDown } from "@zorel/ui"
import { ending } from "@zorel/ui/reply-ending"
import { type ReactNode, useState } from "react"
import { engine } from "../../../engine"
import { usePhone } from "../../../shell/phone-nav"
import { useShell } from "../../../shell/store"
import { toneOf, useChatCtx } from "../chat-context"
import { Markdown } from "../markdown"
import { agentName, modelName, switchText } from "../model/labels"
import { asksOf, type PartLook, retryOf } from "../model/team"
import { stepName } from "../model/step-names"
import { ArtifactLine } from "../rows/artifact-cards"
import { BARE, WAIT_CARD } from "../rows/parts"
import { RequestCard } from "../rows/request-card"
import { LiveStep } from "../rows/steps"
import type { Trace, TracePart, WorkStep } from "../types"
import { m } from "./messages"
import { Spent, StatePill } from "./state"

const SHEET = "phone:absolute phone:inset-x-0 phone:top-auto phone:bottom-0 phone:z-5 phone:h-auto phone:max-h-[74%] phone:animate-sheet-in phone:rounded-t-sheet phone:border phone:border-b-0 phone:border-border-floating phone:bg-float phone:shadow-float"
/** Newest steps are the ones looked for; the rest is in Time. */
const STEPS_SHOWN = 40

function Part({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2" aria-label={name}>
      <h3 className="m-0 text-small leading-small font-medium text-fg-dim">{name}</h3>
      {children}
    </section>
  )
}

/** What counts as done, each with what shows it. */
function Checks({ checks }: { checks: TracePart["checks"] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0 text-body-sm leading-body">
      {checks.map((c) => (
        <li key={c.text} className="flex items-start gap-2.5">
          <span className="grid h-(--leading-body) w-4 flex-none place-items-center" aria-hidden>{c.proof ? <Success size={16} className="text-success" /> : <span className="size-3 rounded-full border-[1.5px] border-fg-dim" />}</span>
          <span className="min-w-0 flex-1 text-fg-secondary wrap-anywhere">
            {c.text}
            {c.proof ? <span className="block text-small leading-small text-fg-muted">{c.proof}</span> : <span className="sr-only"> {m("notShown")}</span>}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** What it did, as the replies list it: each step opens to what it ran and printed. */
function Steps({ steps }: { steps: readonly WorkStep[] }) {
  return (
    <ol className="m-0 ml-2.5 flex list-none flex-col border-l border-border-strong p-0 pl-5.5 [&_[data-state]]:bg-surface phone:[&_[data-state]]:bg-float">
      {steps.slice(-STEPS_SHOWN).map((s) => <LiveStep key={s.id} stepKey={`map-${s.id}`} step={s} current={false} />)}
    </ol>
  )
}

function Files({ part }: { part: TracePart }) {
  if (part.artifacts.length + part.changes.length === 0) return null
  return (
    <Part name={m("files")}>
      <div className="flex flex-col gap-1.5">
        {part.artifacts.map((id) => <ArtifactLine key={id} id={id} />)}
        {part.changes.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-body-sm">
            {part.changes.map((c) => (
              <li key={c.path} className="flex items-center gap-3">
                <span className="min-w-0 flex-1 truncate text-fg-secondary" title={c.path}>{c.path}</span>
                <span className="flex-none text-small tabular-nums"><span className="text-success">+{c.added}</span> <span className="text-danger">−{c.removed}</span></span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Part>
  )
}

/** The technical part, folded. */
function Details({ part, model, switches }: { part: TracePart; model: string | undefined; switches: readonly string[] }) {
  const [open, setOpen] = useState(false)
  const facts = [
    ...(model ? [[m("model"), model]] : []),
    [t("chat.trace.tokens"), formatCompact(part.inputTokens + part.outputTokens)],
    [t("chat.trace.cost"), formatCost(part.cost)]
  ]
  return (
    <section className="flex flex-col border-t border-border pt-3">
      <button type="button" className={cx(BARE, "flex min-h-7 w-full items-center justify-between text-body-sm text-fg-muted hover:text-fg touch:min-h-11")} aria-expanded={open} onClick={() => setOpen(!open)}>
        {m("details")}
        <ChevronRight size={16} aria-hidden data-open={open} className="flex-none text-fg-dim transition-transform duration-(--dur-fast) data-[open=true]:rotate-90 motion-reduce:transition-none" />
      </button>
      <Collapse open={open}>
        <dl className="m-0 flex flex-col gap-1.5 pt-2 text-body-sm">
          {facts.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4">
              <dt className="text-fg-muted">{label}</dt>
              <dd className="m-0 min-w-0 truncate text-fg-secondary tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {switches.map((text) => <p key={text} className="m-0 pt-2 text-small leading-small text-fg-muted">{text}</p>)}
      </Collapse>
    </section>
  )
}

interface PartPanelProps {
  part: TracePart
  parts: readonly TracePart[]
  look: PartLook
  trace: Trace
  readAt: number
  onOpen: (id: string) => void
  onClose: () => void
  /** Leaves the map, for the conversation. */
  onLeave: () => void
}

export function PartPanel({ part, parts, look, trace, readAt, onOpen, onClose, onLeave }: PartPanelProps) {
  const ctx = useChatCtx()
  const { approvals } = useShell()
  const phone = usePhone()
  const drag = useDragDown(onClose)
  const name = agentName(ctx.agents, part.agentId)
  const turns = trace.turns.filter((x) => part.turnIds.includes(x.id))
  const steps = turns.flatMap((x) => x.steps).filter((s) => s.tool !== "thought" && s.tool !== "reply")
  const now = steps.findLast((s) => s.status === "running")
  const before = steps.filter((s) => s !== now && s.status !== "waiting")
  const at = turns.findLast((x) => x.state === "running")
  const asker = parts.find((p) => p.id === part.parentId)
  const leads = !asker
  // A report's own shape, as the server closes it with the task's link; any other text is said as it is.
  const said = part.result ? report(`${part.result}\n\n[x](#/chat/${part.chatId})`) : undefined
  const words = said?.result || part.result
  const retry = look === "failed" ? retryOf(part, parts) : undefined
  const ended = look !== "queued" && look !== "running" && look !== "needs"
  const reason = ending(part.error, ctx.agents.find((a) => a.id === part.agentId)?.budgetPeriod)?.text ?? words ?? m("failedPlain")
  const model = turns.flatMap((x) => x.calls).at(-1)?.model

  return (
    <SidePanel ref={phone ? drag : undefined} className={cx("w-81", SHEET)} aria-label={name}>
      {phone && <div className="flex flex-none touch-none justify-center pt-2.5" aria-hidden><div className="h-1 w-9 rounded-full bg-border-strong" /></div>}
      <header className="flex flex-none items-center gap-2.5 py-3 pr-3 pl-4">
        <AgentFace {...toneOf(ctx.agents, part.agentId)} size={32} working={look === "running"} />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <h2 className="m-0 w-full truncate text-body leading-body font-semibold">{name}</h2>
          <StatePill look={look} ms={part.workedMs} readAt={readAt} full />
        </div>
        <IconButton icon={Close} label={t("common.close")} className="self-start" onPress={onClose} />
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 pb-4">
        <div>
          <p className="m-0 text-body-sm leading-body text-fg-secondary wrap-anywhere">{part.title || m("coordinates")}</p>
          <p className="m-0 mt-0.5 text-small leading-small text-fg-dim">
            {m("askedBy", { name: asker ? agentName(ctx.agents, asker.agentId) : m("you") })}
            {part.turnIds.length > 0 && <> · <Spent ms={part.workedMs} readAt={readAt} runs={look === "running"} /></>}
            {part.cost > 0 && ` · ${formatCost(part.cost)}`}
          </p>
        </div>

        {asksOf(part, approvals).map((a) => <div key={a.id} className={cx(WAIT_CARD, "p-3.5")}><RequestCard approval={a} look="bare" /></div>)}
        {look === "running" && (
          <p role="status" className="m-0 flex items-center gap-2.5 rounded-control bg-success-soft px-3 py-2.5 text-body-sm leading-5 wrap-anywhere">
            <span aria-hidden className="size-1.75 flex-none rounded-full bg-success motion-safe:animate-[chat-pulse_1.6s_ease-in-out_infinite]" />
            {now ? stepName(now).words : m(at ? "thinking" : "waitsTeam")}
          </p>
        )}
        {look === "failed" && (
          <>
            <p className="m-0 rounded-control bg-danger-soft px-3 py-2.5 text-body-sm leading-5 wrap-anywhere">{reason}</p>
            {retry && <Button size="sm" className="self-start" onPress={() => onOpen(retry.id)}>{m("seeRetry")}<ArrowRight size={16} aria-hidden /></Button>}
          </>
        )}
        {look === "stopped" && <p className="m-0 text-body-sm text-fg-muted">{m("stoppedPlain")}</p>}
        {look === "queued" && (
          <>
            {part.detail && <Part name={m("asked")}><p className="m-0 text-body-sm leading-body text-fg-secondary whitespace-pre-wrap wrap-anywhere">{part.detail}</p></Part>}
            <p className="m-0 text-body-sm text-fg-muted">{m("notStarted")}</p>
          </>
        )}

        {leads && part.checks.length > 0 && <Part name={m("goal")}><Checks checks={part.checks} /></Part>}
        {ended && look !== "failed" && words && <Part name={m("delivery")}><div className="text-body-sm text-fg-secondary [&_*]:text-body-sm"><Markdown text={words} /></div></Part>}
        <Files part={part} />
        {!leads && part.checks.length > 0 && <Part name={m(part.checks.some((c) => c.proof) ? "checked" : "doneWhen")}><Checks checks={part.checks} /></Part>}
        {part.checks.length === 0 && said?.evidence && <Part name={m("checked")}><p className="m-0 text-body-sm leading-body text-fg-secondary wrap-anywhere">{said.evidence}</p></Part>}
        {before.length > 0 && <Part name={m(ended ? "didAll" : "did")}><Steps steps={before} /></Part>}
        {part.turnIds.length > 0 && <Details part={part} model={model && modelName(model, ctx.models)} switches={turns.flatMap((x) => x.switches).map((sw) => switchText(sw, ctx.accounts, ctx.models))} />}
      </div>
      {part.turnIds.length > 0 && (
        <footer className="flex flex-none items-center justify-between gap-2 border-t border-border px-4 py-2.5">
          <Button size="sm" onPress={() => (onLeave(), part.chatId !== ctx.chatId && ctx.actions.openTask(part.chatId))}>{m("openChat")}</Button>
          {at && <Button variant="ghost" size="sm" onPress={() => void engine.chats.interrupt(part.chatId, at.id).catch((error: unknown) => console.error("interrupt", error))}>{m("stop")}</Button>}
        </footer>
      )}
    </SidePanel>
  )
}
