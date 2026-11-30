// A step's own settings, by kind (apps/desktop routines/flow/fields.rs): a name, then what the kind needs. The trigger
// says what starts the routine; a tool step picks a connector's tool and fills its inputs; the agent gets what to do; a
// check, a condition and an "Ask me" decide which way it goes. Test now tries a step alone.
import { Button, Field, Select, Switch } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { Trash2 } from "lucide-react"
import { useState } from "react"
import type { Routine } from "../data"
import { weekdayAbbr, weekdayName } from "../dates"
import { tk } from "../i18n"
import { oncePassed, weekly, weeklyCron } from "../week"
import { ArgsForm } from "./args-form"
import { kindIcon, ON, title } from "./kinds"
import { earlierValues, refOf, text, type Graph, type Node } from "./model"
import { Hint, needOf, ToolPicker } from "./tool-picker"
import { TestButton, TestResult } from "./test-result"
import type { FlowEditorState } from "./use-flow-editor"

const WEEKDAYS = [1, 2, 3, 4, 5]
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]
/** A watch reads at most this many other channels (the contract's RoutineWatch.more). */
const MORE_MAX = 9
const num = (v: unknown, fallback: string) => (typeof v === "number" ? String(v) : fallback)
const asArgs = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

function Pick({ label, options, value, onChange }: { label: string; options: Array<{ id: string; label: string }>; value: string | null; onChange: (id: string) => void }) {
  return <div className="rt-stack"><span className="zr-field-label">{label}</span><Select label={label} options={options} value={value} onChange={onChange} /></div>
}

/** A text input that commits on every change. */
function Text({ label, value, onChange, multiline, description, placeholder }: { label: string; value: string; onChange: (v: string) => void; multiline?: boolean; description?: string; placeholder?: string }) {
  return <Field label={label} value={value} onChange={onChange} multiline={multiline} description={description} placeholder={placeholder} />
}

export function StepFields({ ed, g, n }: { ed: FlowEditorState; g: Graph; n: Node }) {
  const label = n.label ?? ""
  const own: Record<Node["kind"], React.ReactNode> = {
    trigger: <TriggerFields ed={ed} n={n} />,
    tool: <ToolFields ed={ed} g={g} n={n} />,
    agent: <AgentFields ed={ed} n={n} />,
    check: <Text label={t("flows.panel.onlyWhen")} description={t("flows.panel.onlyWhenHint")} multiline value={text(n, "onlyWhen")} onChange={(v) => ed.set(n.id, "onlyWhen", v)} />,
    condition: <ConditionFields ed={ed} g={g} n={n} />,
    approval: <ApprovalFields ed={ed} n={n} />,
    end: <Hint>{t("flows.endHint")}</Hint>
  }
  return (
    <div className="rt-stack rt-fields">
      <p className="rt-muted">{tk(`flows.kindHint.${n.kind}`)}</p>
      <Text label={t("flows.panel.label")} value={label} placeholder={title({ ...n, label: undefined })} onChange={(v) => ed.edit((x) => ({ ...x, nodes: x.nodes.map((m) => { if (m.id !== n.id) return m; const { label: _l, ...rest } = m; return v.trim() ? { ...rest, label: v } : rest }) }))} />
      {own[n.kind]}
    </div>
  )
}

function ToolFields({ ed, g, n }: { ed: FlowEditorState; g: Graph; n: Node }) {
  const retries = num(n.config.retries, "1")
  return (
    <>
      <ToolPicker ed={ed} n={n} need="any" apply={(c) => ed.config(n.id, c)} />
      {text(n, "tool") !== "" && (
        <>
          <ArgsForm ed={ed} id={n.id} serverId={text(n, "serverId")} tool={text(n, "tool")} args={asArgs(n.config.args)} onArgs={(a) => ed.set(n.id, "args", a)} sources={earlierValues(g, n.id)} />
          <div className="rt-stack">
            <span className="zr-field-label">{t("flows.panel.retries")}</span>
            <Select label={t("flows.panel.retries")} options={[0, 1, 2, 3].map((r) => ({ id: String(r), label: t("flows.panel.retryCount", { count: r }) }))} value={retries} onChange={(v) => ed.set(n.id, "retries", Number(v))} />
            <span className="zr-field-hint">{t("flows.panel.retriesHint")}</span>
          </div>
          {!ed.isNew && <TestButton label={t("flows.panel.test")} running={ed.tests[n.id]?.kind === "running"} onPress={() => void ed.test(n.id, false)} />}
          <TestResult result={ed.tests[n.id]} />
        </>
      )}
    </>
  )
}

function AgentFields({ ed, n }: { ed: FlowEditorState; n: Node }) {
  const agent = ed.agentRow
  // What the step's agent may reach: its connectors with the grant it has (the server's own rule).
  const grants = ((agent?.permissions as { grants?: Record<string, string> } | undefined)?.grants ?? {})
  const reach = ed.servers
    .filter((s) => s.enabled && (s.projectId === null || s.projectId === (agent?.projectId ?? null)))
    .flatMap((s) => {
      const grant = grants[s.id] ?? (s.mode === "read" ? "read" : "write")
      return grant === "none" ? [] : [t(grant === "read" ? "flows.panel.readOnly" : "flows.panel.readWrite", { name: s.name })]
    })
  return (
    <>
      <Text label={t("flows.panel.prompt")} description={t("flows.panel.promptHint", { agent: agent?.name ?? "" })} multiline value={text(n, "prompt")} onChange={(v) => ed.set(n.id, "prompt", v)} />
      <p><span className="rt-muted">{t("flows.panel.canUse")}</span> {reach.length ? reach.join(", ") : t("flows.panel.noConnectors")}</p>
    </>
  )
}

function ConditionFields({ ed, g, n }: { ed: FlowEditorState; g: Graph; n: Node }) {
  const rule = text(n, "rule")
  const ask = rule === "ask"
  const sources = earlierValues(g, n.id)
  const options = [...(ask ? [{ id: "", label: t("flows.panel.stepBefore") }] : []), ...sources.map((s) => ({ id: s.id, label: title(s) }))]
  const current = refOf(n.config.input)?.from ?? ""
  const arg = text(n, "arg")
  return (
    <>
      <Pick label={t("flows.panel.rule")} options={["hasItems", "isEmpty", "contains", "equals", "ask"].map((r) => ({ id: r, label: tk(`flows.rule.${r}`) }))} value={rule} onChange={(v) => ed.set(n.id, "rule", v)} />
      <Pick label={t("flows.panel.input")} options={options} value={current === "" && !ask ? null : current} onChange={(v) => ed.set(n.id, "input", v ? { $from: v } : undefined)} />
      {rule !== "hasItems" && rule !== "isEmpty" && <Text label={ask ? t("flows.panel.question") : t("flows.panel.text")} multiline={ask} value={arg} onChange={(v) => ed.set(n.id, "arg", v)} />}
      {ask && <Pick label={t("flows.panel.default")} options={[{ id: "yes", label: t("flows.branch.yes") }, { id: "no", label: t("flows.branch.no") }]} value={text(n, "defaultBranch") === "no" ? "no" : "yes"} onChange={(v) => ed.set(n.id, "defaultBranch", v)} />}
    </>
  )
}

function ApprovalFields({ ed, n }: { ed: FlowEditorState; n: Node }) {
  return (
    <>
      <Text label={t("flows.panel.ask")} description={t("flows.panel.askHint")} multiline value={text(n, "summary")} onChange={(v) => ed.set(n.id, "summary", v)} />
      <Pick label={t("flows.panel.expires")} options={[15, 30, 60, 240, 1440].map((m) => ({ id: String(m), label: t("flows.panel.minutes", { count: m }) }))} value={num(n.config.expiresMinutes, "30")} onChange={(v) => ed.set(n.id, "expiresMinutes", Number(v))} />
    </>
  )
}

function ScheduleFields({ ed, n }: { ed: FlowEditorState; n: Node }) {
  const cron = text(n, "cron")
  const parsed = weekly(cron) ?? (cron.trim() === "" ? { days: WEEKDAYS, h: 9, m: 0 } : null)
  const [raw, setRaw] = useState(false)
  if (!parsed || raw) {
    const drawable = weekly(cron) !== null && (() => { const w = weekly(cron)!; return weeklyCron(w.days, w.h, w.m) === cron.trim() })()
    return (
      <>
        <Field label={t("flows.panel.cron")} description={t("flows.panel.cronHint")} value={cron} placeholder="0 9 * * 1-5" onChange={(v) => ed.set(n.id, "cron", v)} />
        <div><Button variant="ghost" size="sm" isDisabled={!drawable} onPress={() => setRaw(false)}>{t("flows.panel.weeklyBack")}</Button></div>
      </>
    )
  }
  const { days, h, m } = parsed
  const time = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`
  const write = (d: number[], hh = h, mm = m) => ed.set(n.id, "cron", weeklyCron(d, hh, mm))
  // A schedule left empty starts on weekdays at 9:00, written down at once.
  if (cron.trim() === "") queueMicrotask(() => write(days))
  return (
    <>
      <div className="rt-stack">
        <span className="zr-field-label">{t("newRoutine.days")}</span>
        <div className="rt-chips" role="group" aria-label={t("newRoutine.days")}>
          {[1, 2, 3, 4, 5, 6, 0].map((d) => {
            const on = days.includes(d)
            return (
              <button key={d} type="button" className="rt-chip rt-day" aria-pressed={on} aria-label={weekdayName(d)} onClick={() => { const next = on ? days.filter((x) => x !== d) : [...days, d].sort((a, b) => a - b); if (next.length > 0) write(next) }}>
                {weekdayAbbr(d).charAt(0).toUpperCase()}
              </button>
            )
          })}
          <Button variant="ghost" size="sm" onPress={() => write(WEEKDAYS)}>{t("newRoutine.weekdays")}</Button>
          <Button variant="ghost" size="sm" onPress={() => write(EVERY_DAY)}>{t("newRoutine.everyDay")}</Button>
        </div>
      </div>
      <TimeInput label={t("flows.panel.time")} value={time} onChange={(v) => { const [hh, mm] = v.split(":"); write(days, Number(hh), Number(mm)) }} />
      <div><Button variant="ghost" size="sm" onPress={() => setRaw(true)}>{t("flows.panel.cron")}</Button></div>
    </>
  )
}

/** The native time input: any minute of the day. */
function TimeInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="zr-field">
      <span className="zr-field-label">{label}</span>
      <input type="time" className="zr-input" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} />
    </label>
  )
}

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` }

function TriggerFields({ ed, n }: { ed: FlowEditorState; n: Node }) {
  const on = text(n, "on")
  const { routines } = useRoutinesList(ed)
  const routine = routines.find((r) => r.id === ed.routineId)
  const testable = ["schedule", "once", "monthly", "watch", "message"].includes(on)
  return (
    <>
      <Pick
        label={t("flows.panel.when")}
        options={ON.map((o) => ({ id: o, label: tk(`flows.trigger.${o}`) }))}
        value={on}
        // A new start keeps nothing of the old one.
        onChange={(v) => ed.config(n.id, (c) => { for (const k of Object.keys(c)) delete c[k]; c.on = v })}
      />
      {on === "schedule" && <ScheduleFields ed={ed} n={n} />}
      {on === "once" && (
        <>
          <label className="zr-field">
            <span className="zr-field-label">{t("flows.panel.date")}</span>
            <input type="date" className="zr-input" min={today()} value={text(n, "date")} onChange={(e) => ed.set(n.id, "date", e.target.value || undefined)} />
          </label>
          <TimeInput label={t("flows.panel.time")} value={text(n, "time")} onChange={(v) => ed.set(n.id, "time", v)} />
          {oncePassed(text(n, "date"), text(n, "time"), Date.now()) && <p role="alert" className="rt-danger">{t("newRoutine.past")}</p>}
        </>
      )}
      {on === "monthly" && (
        <>
          <div className="rt-stack">
            <span className="zr-field-label">{t("flows.panel.day")}</span>
            <Select label={t("flows.panel.day")} options={Array.from({ length: 31 }, (_, i) => ({ id: String(i + 1), label: String(i + 1) }))} value={typeof n.config.day === "number" ? String(n.config.day) : null} onChange={(v) => ed.set(n.id, "day", Number(v))} />
            <span className="zr-field-hint">{t("flows.panel.dayHint")}</span>
          </div>
          <TimeInput label={t("flows.panel.time")} value={text(n, "time")} onChange={(v) => ed.set(n.id, "time", v)} />
        </>
      )}
      {(on === "watch" || on === "message") && <WatchFields ed={ed} n={n} />}
      {on === "webhook" && (
        <>
          <Hint>{t("flows.triggerHint.webhook")}</Hint>
          <HookAddress routine={routine} />
        </>
      )}
      {["manual", "dayStart"].includes(on) && <Hint>{tk(`flows.triggerHint.${on}`)}</Hint>}
      {testable && (
        <>
          <TestButton label={t("flows.panel.testTrigger")} running={ed.tests[n.id]?.kind === "running"} onPress={() => void ed.test(n.id, true)} />
          <TestResult result={ed.tests[n.id]} />
        </>
      )}
    </>
  )
}

/** The routines the editor was given (for its call address). */
function useRoutinesList(ed: FlowEditorState): { routines: readonly Routine[] } {
  return { routines: ed.routinesList }
}

function HookAddress({ routine }: { routine: Routine | undefined }) {
  // HACK: the engine's base address lives in the Rust shell; only the path is shown until the shell exposes it.
  const address = routine?.token ? `/api/hooks/${routine.token}` : null
  if (!address) return <Hint>{t("flows.panel.callAddressLater")}</Hint>
  return (
    <div className="rt-stack">
      <span className="zr-field-label">{t("flows.panel.callAddress")}</span>
      <code className="rt-code">{address}</code>
      <span className="zr-field-hint">{t("flows.panel.callAddressHint")}</span>
      <div><Button variant="secondary" size="sm" onPress={() => void navigator.clipboard.writeText(address).catch((e) => console.error("copy failed", e))}>{t("common.copy")}</Button></div>
    </div>
  )
}

function WatchFields({ ed, n }: { ed: FlowEditorState; n: Node }) {
  const more = Array.isArray(n.config.more) ? (n.config.more as Array<Record<string, unknown>>) : []
  const every = num(n.config.every, "5")
  const serverId = text(n, "serverId")
  const tool = text(n, "tool")
  return (
    <>
      <ToolPicker ed={ed} n={n} need={needOf(n)} apply={(c) => ed.config(n.id, c)} />
      {tool !== "" && (
        <>
          <ArgsForm ed={ed} id={n.id} serverId={serverId} tool={tool} args={asArgs(n.config.args)} onArgs={(a) => ed.set(n.id, "args", a)} sources={[]} />
          {more.map((args, i) => (
            <div key={i} className="rt-card rt-stack">
              <div className="rt-row-between">
                <span className="rt-muted">{t("flows.panel.channel", { n: i + 2 })}</span>
                <Button variant="ghost" size="sm" className="zr-icon-button" aria-label={t("flows.panel.removeChannel")} onPress={() => ed.config(n.id, (c) => { const next = more.filter((_, j) => j !== i); if (next.length) c.more = next; else delete c.more })}><Trash2 size={14} aria-hidden /></Button>
              </div>
              <ArgsForm ed={ed} id={`${n.id}~more~${i}`} serverId={serverId} tool={tool} args={args} onArgs={(a) => ed.config(n.id, (c) => { c.more = more.map((m, j) => (j === i ? a : m)) })} sources={[]} />
            </div>
          ))}
          {more.length < MORE_MAX && <div><Button variant="secondary" size="sm" onPress={() => ed.config(n.id, (c) => { c.more = [...more, {}] })}>{t("flows.panel.addChannel")}</Button></div>}
          <Text label={t("flows.panel.filter")} description={t("flows.panel.filterHint")} placeholder={t("flows.panel.filterPlaceholder")} value={text(n, "filter")} onChange={(v) => ed.set(n.id, "filter", v || undefined)} />
          <Pick label={t("flows.panel.every")} options={[1, 5, 15, 60].map((m) => ({ id: String(m), label: t("flows.every", { count: m }) }))} value={every} onChange={(v) => ed.set(n.id, "every", Number(v))} />
          <Switch isSelected={n.config.lookFirst === true} onChange={(on) => ed.set(n.id, "lookFirst", on)}>{t("flows.panel.lookFirst")}</Switch>
        </>
      )}
    </>
  )
}

