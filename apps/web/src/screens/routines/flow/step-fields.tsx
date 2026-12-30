// A step's own settings, by kind (apps/desktop routines/flow/fields.rs): what the kind needs, then a name for it. The trigger
// says what starts the routine; a tool step picks a connector's tool and fills its inputs; the agent gets what to do; a
// check, a condition and an "Ask me" decide which way it goes. Test now tries a step alone.
import { Button, DatePicker, Field, Switch, TimeField, SelectField } from "@zorel/ui"
import { Radio, RadioGroup } from "react-aria-components"
import { t } from "@zorel/i18n"
import { Trash } from "@zorel/icons"
import { useState } from "react"
import type { Routine } from "../data"
import { weekdayAbbr, weekdayName } from "../../agenda/format"
import { tk } from "../i18n"
import { m } from "../messages"
import { oncePassed, weekly, weeklyCron } from "../week"
import { CODE, Chip, Fields, Problem, Stack, Surface } from "../parts"
import { ArgsForm } from "./args-form"
import { ON, startIcon, title } from "./kinds"
import { earlierValues, refOf, text, type Graph, type Node } from "./model"
import { Hint, needOf, ToolPicker } from "./tool-picker"
import { TestButton, TestResult } from "./test-result"
import type { FlowEditorState } from "./use-flow-editor"

const WEEKDAYS = [1, 2, 3, 4, 5]
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]
/** What each start does, in a sentence (a schedule says its own, with its days and time). */
const SUMMARY: Record<string, string> = { manual: "hand", dayStart: "dayStart", webhook: "script", watch: "arrives", message: "arrives" }
/** A watch reads at most this many other channels (the contract's RoutineWatch.more). */
const MORE_MAX = 9
const num = (v: unknown, fallback: string) => (typeof v === "number" ? String(v) : fallback)
const asArgs = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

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
    <Fields>
      <p className="m-0 text-small text-fg-muted">{tk(`flows.kindHint.${n.kind}`)}</p>
      {own[n.kind]}
      <Text label={m("stepName")} value={label} placeholder={title({ ...n, label: undefined })} onChange={(v) => ed.edit((x) => ({ ...x, nodes: x.nodes.map((node) => { if (node.id !== n.id) return node; const { label: _l, ...rest } = node; return v.trim() ? { ...rest, label: v } : rest }) }))} />
    </Fields>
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
            <SelectField label={t("flows.panel.retries")} description={t("flows.panel.retriesHint")} options={[0, 1, 2, 3].map((r) => ({ id: String(r), label: t("flows.panel.retryCount", { count: r }) }))} value={retries} onChange={(v) => ed.set(n.id, "retries", Number(v))} />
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
    .filter((s) => s.enabled && (s.projectId === null || ed.homes.includes(s.projectId)))
    .flatMap((s) => {
      const grant = grants[s.id] ?? "none" // a connector it was given nothing for: no access
      return grant === "none" ? [] : [t(grant === "read" ? "flows.panel.readOnly" : "flows.panel.readWrite", { name: s.name })]
    })
  return (
    <>
      <Text label={t("flows.panel.prompt")} description={t("flows.panel.promptHint", { agent: agent?.name ?? "" })} multiline value={text(n, "prompt")} onChange={(v) => ed.set(n.id, "prompt", v)} />
      <p className="m-0"><span className="text-fg-muted">{t("flows.panel.canUse")}</span> {reach.length ? reach.join(", ") : t("flows.panel.noConnectors")}</p>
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
      <SelectField label={t("flows.panel.rule")} options={["hasItems", "isEmpty", "contains", "equals", "ask"].map((r) => ({ id: r, label: tk(`flows.rule.${r}`) }))} value={rule} onChange={(v) => ed.set(n.id, "rule", v)} />
      <SelectField label={t("flows.panel.input")} options={options} value={current === "" && !ask ? null : current} onChange={(v) => ed.set(n.id, "input", v ? { $from: v } : undefined)} />
      {rule !== "hasItems" && rule !== "isEmpty" && <Text label={ask ? t("flows.panel.question") : t("flows.panel.text")} multiline={ask} value={arg} onChange={(v) => ed.set(n.id, "arg", v)} />}
      {ask && <SelectField label={t("flows.panel.default")} options={[{ id: "yes", label: t("flows.branch.yes") }, { id: "no", label: t("flows.branch.no") }]} value={text(n, "defaultBranch") === "no" ? "no" : "yes"} onChange={(v) => ed.set(n.id, "defaultBranch", v)} />}
    </>
  )
}

function ApprovalFields({ ed, n }: { ed: FlowEditorState; n: Node }) {
  return (
    <>
      <Text label={t("flows.panel.ask")} description={t("flows.panel.askHint")} multiline value={text(n, "summary")} onChange={(v) => ed.set(n.id, "summary", v)} />
      <SelectField label={t("flows.panel.expires")} options={[15, 30, 60, 240, 1440].map((m) => ({ id: String(m), label: t("flows.panel.minutes", { count: m }) }))} value={num(n.config.expiresMinutes, "30")} onChange={(v) => ed.set(n.id, "expiresMinutes", Number(v))} />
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
  const { days, h, m: min } = parsed
  const time = `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`
  const write = (d: number[], hh = h, mm = min) => ed.set(n.id, "cron", weeklyCron(d, hh, mm))
  // A schedule left empty starts on weekdays at 9:00, written down at once.
  if (cron.trim() === "") queueMicrotask(() => write(days))
  const which = days.length === 7 ? t("newRoutine.everyDayLower") : days.join() === WEEKDAYS.join() ? t("newRoutine.weekdaysLower") : [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map(weekdayAbbr).join(", ")
  return (
    <>
      <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
        <Stack>
          <span className="zr-field-label">{t("newRoutine.days")}</span>
          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would add its own border and legend layout to a row of buttons; role=group names the row */}
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t("newRoutine.days")}>
            {[1, 2, 3, 4, 5, 6, 0].map((d) => {
              const on = days.includes(d)
              return (
                <Chip key={d} className="h-(--control-h) w-(--control-h) px-0" aria-pressed={on} aria-label={weekdayName(d)} onClick={() => { const next = on ? days.filter((x) => x !== d) : [...days, d].sort((a, b) => a - b); if (next.length > 0) write(next) }}>
                  {weekdayAbbr(d).charAt(0).toUpperCase()}
                </Chip>
              )
            })}
            <Button variant="ghost" size="sm" onPress={() => write(WEEKDAYS)}>{t("newRoutine.weekdays")}</Button>
            <Button variant="ghost" size="sm" onPress={() => write(EVERY_DAY)}>{t("newRoutine.everyDay")}</Button>
          </div>
        </Stack>
        <TimeField label={t("flows.panel.time")} value={time} onChange={(v) => { const [hh, mm] = v.split(":"); write(days, Number(hh), Number(mm)) }} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <Hint>{t("newRoutine.summary.weekly", { days: which, time })}</Hint>
        <Button variant="ghost" size="sm" className="-mx-2.5" onPress={() => setRaw(true)}>{m("asCron")}</Button>
      </div>
    </>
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
      {/* A new start keeps nothing of the old one. */}
      <RadioGroup aria-label={t("flows.panel.when")} value={on} onChange={(v) => ed.config(n.id, (c) => { for (const k of Object.keys(c)) delete c[k]; c.on = v })} className="grid grid-cols-2 gap-1.5 phone:grid-cols-1">
        {ON.map((o) => {
          const Icon = startIcon(o)
          return (
            <Radio key={o} value={o} className="flex min-h-10 cursor-default items-center gap-2.5 rounded-control bg-control/50 px-3 py-1.5 text-body-sm font-medium text-fg-secondary outline-none transition-colors duration-(--dur-fast) data-[focus-visible]:bg-control data-[hovered]:bg-control data-[selected]:bg-accent-soft data-[selected]:text-accent-text motion-reduce:transition-none touch:min-h-11">
              <Icon size={16} aria-hidden className="flex-none" />{tk(`flows.trigger.${o}`)}
            </Radio>
          )
        })}
      </RadioGroup>
      {SUMMARY[on] && <Hint>{tk(`newRoutine.summary.${SUMMARY[on]}`)}</Hint>}
      {on === "schedule" && <ScheduleFields ed={ed} n={n} />}
      {on === "once" && (
        <>
          <DatePicker label={t("flows.panel.date")} min={today()} value={text(n, "date")} onChange={(day) => ed.set(n.id, "date", day)} />
          <TimeField label={t("flows.panel.time")} value={text(n, "time")} onChange={(v) => ed.set(n.id, "time", v)} />
          {oncePassed(text(n, "date"), text(n, "time"), Date.now()) && <Problem role="alert">{t("newRoutine.past")}</Problem>}
        </>
      )}
      {on === "monthly" && (
        <>
          <SelectField label={t("flows.panel.day")} description={t("flows.panel.dayHint")} options={Array.from({ length: 31 }, (_, i) => ({ id: String(i + 1), label: String(i + 1) }))} value={typeof n.config.day === "number" ? String(n.config.day) : null} onChange={(v) => ed.set(n.id, "day", Number(v))} />
          <TimeField label={t("flows.panel.time")} value={text(n, "time")} onChange={(v) => ed.set(n.id, "time", v)} />
          {typeof n.config.day === "number" && text(n, "time") !== "" && <Hint>{t("newRoutine.summary.monthly", { day: n.config.day, time: text(n, "time") })}</Hint>}
        </>
      )}
      {(on === "watch" || on === "message") && <WatchFields ed={ed} n={n} />}
      {on === "webhook" && (
        <HookAddress routine={routine} />
      )}
      {testable && (
        <>
          <TestButton label={["schedule", "once", "monthly"].includes(on) ? m("nextRuns") : t("flows.panel.testTrigger")} running={ed.tests[n.id]?.kind === "running"} onPress={() => void ed.test(n.id, true)} />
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
    <Stack>
      <span className="zr-field-label">{t("flows.panel.callAddress")}</span>
      <code className={CODE}>{address}</code>
      <span className="zr-field-hint">{t("flows.panel.callAddressHint")}</span>
      <div><Button variant="secondary" size="sm" onPress={() => void navigator.clipboard.writeText(address).catch((e) => console.error("copy failed", e))}>{t("common.copy")}</Button></div>
    </Stack>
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
            // biome-ignore lint/suspicious/noArrayIndexKey: extra channels have no id; they are removed by index
            <Surface as={Stack} key={i}>
              <div className="flex items-center justify-between gap-3">
                <span className="text-fg-muted">{t("flows.panel.channel", { n: i + 2 })}</span>
                <Button variant="ghost" size="sm" className="zr-icon-button" aria-label={t("flows.panel.removeChannel")} onPress={() => ed.config(n.id, (c) => { const next = more.filter((_, j) => j !== i); if (next.length) c.more = next; else delete c.more })}><Trash size={16} aria-hidden /></Button>
              </div>
              <ArgsForm ed={ed} id={`${n.id}~more~${i}`} serverId={serverId} tool={tool} args={args} onArgs={(a) => ed.config(n.id, (c) => { c.more = more.map((m, j) => (j === i ? a : m)) })} sources={[]} />
            </Surface>
          ))}
          {more.length < MORE_MAX && <div><Button variant="secondary" size="sm" onPress={() => ed.config(n.id, (c) => { c.more = [...more, {}] })}>{t("flows.panel.addChannel")}</Button></div>}
          <Text label={t("flows.panel.filter")} description={t("flows.panel.filterHint")} placeholder={t("flows.panel.filterPlaceholder")} value={text(n, "filter")} onChange={(v) => ed.set(n.id, "filter", v || undefined)} />
          <SelectField label={t("flows.panel.every")} options={[1, 5, 15, 60].map((m) => ({ id: String(m), label: t("flows.every", { count: m }) }))} value={every} onChange={(v) => ed.set(n.id, "every", Number(v))} />
          <Switch isSelected={n.config.lookFirst === true} onChange={(on) => ed.set(n.id, "lookFirst", on)}>{t("flows.panel.lookFirst")}</Switch>
        </>
      )}
    </>
  )
}

