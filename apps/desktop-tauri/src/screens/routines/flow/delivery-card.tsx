// Where a routine's result goes (apps/desktop routines/flow/delivery.rs), as the last card of its steps: where the runs
// happen, when you're told, where (a notification, Telegram, a page it keeps up to date), urgent, look first; and up to
// three connector destinations (a write tool that takes text, its text input taking the result).
import { Button, Select, Switch } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { Send, Trash2 } from "lucide-react"
import { tk } from "../i18n"
import { ArgsForm } from "./args-form"
import { CHANNELS, MAX_DESTINATIONS, needsPage, RUN_IN, TELLS, type Destination } from "./delivery"
import { outside, type FlowEditorState } from "./use-flow-editor"
import { text, type Node } from "./model"
import { textFieldOf } from "./rules"
import { TestResult } from "./test-result"
import { Hint, ToolPicker } from "./tool-picker"

const DEST = "dest"

function Pick({ label, hint, options, value, onChange, placeholder }: { label: string; hint?: string; options: Array<{ id: string; label: string }>; value: string | null; onChange: (id: string) => void; placeholder?: string }) {
  return (
    <div className="rt-stack">
      <span className="zr-field-label">{label}</span>
      <Select label={label} options={options} value={value} onChange={onChange} placeholder={placeholder} />
      {hint && <span className="zr-field-hint">{hint}</span>}
    </div>
  )
}

export function DeliveryCard({ ed }: { ed: FlowEditorState }) {
  const d = ed.delivery
  const g = ed.graph
  if (!d || !g) return null
  const agent = ed.agentRow
  const own = new Set(ed.routinesList.map((r) => r.chatId))
  const chats = ed.chats.filter((c) => !own.has(c.id)).sort((a, b) => b.at - a.at)
  const fits = (scope: string) => scope === "user" || (!!agent && (scope === `agent:${agent.id}` || (agent.projectId !== null && scope === `project:${agent.projectId}`)))
  const pages = ed.pages.filter((p) => fits(p.scope))
  const out = outside(g)
  const summary = [tk(`routines.tell.${d.tell}`), d.channels.map((c) => tk(`routines.channels.${c}`)).join(", ")].filter(Boolean).join(" · ")
  const addDest = () => ed.setAdding({ id: DEST, kind: "tool", x: 0, y: 0, config: { serverId: "", tool: "", args: {}, textField: "" } })
  return (
    <section className={`rt-card rt-delivery${needsPage(d) ? " rt-needs" : ""}`} aria-label={t("newRoutine.resultTitle")}>
      <div className="rt-step-head">
        <span className="rt-tile" style={{ ["--tile" as string]: "var(--color-accent)" }} aria-hidden><Send size={18} /></span>
        <span className="rt-item-text"><strong>{t("newRoutine.resultTitle")}</strong><span className="rt-trunc rt-muted">{summary}</span></span>
      </div>
      <div className="rt-stack rt-fields">
        <Pick label={t("runIn.title")} hint={tk(`runIn.${d.runIn === "chat" ? "pick" : d.runIn}Hint`)} options={RUN_IN.map((k) => ({ id: k, label: tk(`runIn.${k}`) }))} value={d.runIn} onChange={(v) => ed.changeDelivery((x) => { x.runIn = v as typeof x.runIn })} />
        {d.runIn === "chat" && (chats.length === 0 ? <Hint>{t("runIn.none")}</Hint> : (
          <>
            <Pick label={t("runIn.pick")} options={chats.map((c) => ({ id: c.id, label: c.title }))} value={d.runChat} placeholder={t("runIn.pickChat")} onChange={(v) => ed.changeDelivery((x) => { x.runChat = v })} />
            {!d.runChat && <p className="rt-danger">{t("runIn.pickMissing")}</p>}
          </>
        ))}
        <Pick label={t("routines.when")} options={TELLS.map((k) => ({ id: k, label: tk(`routines.tell.${k}`) }))} value={d.tell} onChange={(v) => ed.changeDelivery((x) => { x.tell = v as typeof x.tell })} />
        <div className="rt-stack">
          <span className="zr-field-label">{t("routines.where")}</span>
          <div className="rt-chips" role="group" aria-label={t("routines.where")}>
            {CHANNELS.map((c) => (
              <button key={c} type="button" className="rt-chip" aria-pressed={d.channels.includes(c)} onClick={() => ed.changeDelivery((x) => { x.channels = x.channels.includes(c) ? x.channels.filter((y) => y !== c) : [...x.channels, c] })}>{tk(`routines.channels.${c}`)}</button>
            ))}
          </div>
        </div>
        {d.channels.includes("page") && (
          <>
            <Pick label={t("routines.page")} options={pages.map((p) => ({ id: p.id, label: p.title }))} value={d.page} placeholder={t("routines.pagePick")} onChange={(v) => ed.changeDelivery((x) => { x.page = v })} />
            {!d.page && <p className="rt-danger">{t("routines.pagePick")}</p>}
          </>
        )}
        <Switch isSelected={d.urgent} onChange={(on) => ed.changeDelivery((x) => { x.urgent = on })}>{t("routines.urgent")}</Switch>
        <span className="zr-field-hint">{t("routines.urgentHint")}</span>
        {out && (
          <>
            <Switch isSelected={d.lookFirst} onChange={(on) => ed.changeDelivery((x) => { x.lookFirst = on })}>{t("routines.lookFirst")}</Switch>
            <span className="zr-field-hint">{t("routines.lookFirstHint")}</span>
          </>
        )}
        <Destinations ed={ed} onAdd={addDest} />
        {out && <p className="rt-hint">{t("routines.outsideNote")}</p>}
      </div>
    </section>
  )
}

function Destinations({ ed, onAdd }: { ed: FlowEditorState; onAdd: () => void }) {
  const d = ed.delivery!
  if (ed.adding) return <AddDestination ed={ed} draft={ed.adding} />
  return (
    <div className="rt-stack">
      <h4 className="rt-heading">{t("deliver.section")}</h4>
      <ul className="rt-plain">
        {d.connectors.map((c, i) => (
          <li key={i} className="rt-dest">
            <Send size={15} aria-hidden />
            <span className="rt-item-text">
              <span className="rt-trunc rt-name">{ed.servers.find((s) => s.id === c.serverId)?.name ?? t("flows.noConnector")} · {c.tool}</span>
              <span className="rt-trunc rt-muted rt-small">{t("deliver.into", { field: c.textField })}</span>
            </span>
            <Switch isSelected={c.inThread === true} onChange={(on) => ed.changeDelivery((x) => { x.connectors[i]!.inThread = on })}>{t("deliver.inThread")}</Switch>
            <Button variant="ghost" size="sm" className="zr-icon-button" aria-label={t("deliver.remove", { tool: c.tool })} onPress={() => ed.changeDelivery((x) => { x.connectors.splice(i, 1) })}><Trash2 size={14} aria-hidden /></Button>
          </li>
        ))}
      </ul>
      {d.connectors.length < MAX_DESTINATIONS && (
        <div className="rt-row-between">
          <span className="rt-muted">{t("deliver.addHint")}</span>
          <Button variant="secondary" size="sm" onPress={onAdd}>{t("deliver.choose")}</Button>
        </div>
      )}
      <p className="rt-hint">{t("deliver.hint")}</p>
    </div>
  )
}

function AddDestination({ ed, draft }: { ed: FlowEditorState; draft: Node }) {
  const apply = (change: (c: Record<string, unknown>) => void) => ed.setAdding((prev) => { if (!prev) return prev; const config = structuredClone(prev.config); change(config); return { ...prev, config } })
  const catalog = ed.catalogs[text(draft, "serverId")]
  const tool = catalog?.kind === "ready" ? catalog.tools.find((x) => x.name === text(draft, "tool")) : undefined
  const chosen = text(draft, "textField")
  const texts = tool ? Object.entries((tool.inputSchema as { properties?: Record<string, { type?: string }> }).properties ?? {}).filter(([, v]) => v.type === "string").map(([k]) => k) : []
  const suggested = tool ? textFieldOf(tool.inputSchema) : undefined
  if (tool && chosen === "" && suggested) queueMicrotask(() => apply((c) => { c.textField = suggested }))
  const required = tool ? ((tool.inputSchema as { required?: string[] }).required ?? []) : []
  const args = (draft.config.args ?? {}) as Record<string, unknown>
  const ready = !!tool && chosen !== "" && required.every((f) => f === chosen || (args[f] !== undefined && args[f] !== null && args[f] !== ""))
  return (
    <div className="rt-card rt-stack rt-adding">
      <h4 className="rt-heading">{t("deliver.add")}</h4>
      <ToolPicker ed={ed} n={draft} need="post" apply={apply} />
      {tool && (texts.length === 0 ? <p className="rt-danger">{t("deliver.noText")}</p> : (
        <Pick label={t("deliver.field")} hint={t("deliver.fieldHint")} options={texts.map((f) => ({ id: f, label: f }))} value={chosen || null} placeholder={t("deliver.fieldPick")} onChange={(v) => apply((c) => { c.textField = v })} />
      ))}
      {tool && chosen !== "" && (
        <>
          <ArgsForm ed={ed} id={DEST} serverId={text(draft, "serverId")} tool={text(draft, "tool")} args={args} omit={chosen} onArgs={(a) => apply((c) => { c.args = a })} sources={[]} />
          <p className="rt-hint">{t("deliver.preview", { tool: tool.name, field: chosen })}</p>
        </>
      )}
      <TestResult result={ed.tests[DEST]} />
      <div className="rt-row-end">
        <Button variant="ghost" size="sm" onPress={() => { ed.setAdding(null); ed.clearTest(DEST) }}>{t("deliver.back")}</Button>
        {/* A new routine tests its destinations once made. */}
        <Button variant="secondary" size="sm" isDisabled={!ready || ed.isNew} onPress={() => void ed.testDestination()}>{t("deliver.test")}</Button>
        <Button variant="primary" size="sm" isDisabled={!ready} onPress={() => {
          const c = draft.config
          const dest: Destination = { serverId: c.serverId as string, tool: c.tool as string, args: c.args as Record<string, unknown>, textField: c.textField as string }
          ed.clearTest(DEST); ed.setAdding(null)
          ed.changeDelivery((x) => { x.connectors.push(dest) })
        }}>{t("deliver.addThis")}</Button>
      </div>
    </div>
  )
}
