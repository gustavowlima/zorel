// Where a routine's result goes (apps/desktop routines/flow/delivery.rs), as the last card of its steps: where the runs
// happen, when you're told, where (a notification, Telegram, a page it keeps up to date), urgent, look first; and up to
// three connector destinations (a write tool that takes text, its text input taking the result).
import { Button, Switch, cx, SelectField } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { Send, Trash } from "@zorel/icons"
import { tk } from "../i18n"
import { Chip, Fields, Heading, Lines, Problem, Stack, Surface, Tile } from "../parts"
import { ArgsForm } from "./args-form"
import { CHANNELS, MAX_DESTINATIONS, needsPage, RUN_IN, TELLS, type Destination } from "./delivery"
import { outside, type FlowEditorState } from "./use-flow-editor"
import { text, type Node } from "./model"
import { textFieldOf } from "./rules"
import { TestResult } from "./test-result"
import { Hint, ToolPicker } from "./tool-picker"

const DEST = "dest"

/** Where the result goes. `bare`: inside a dialog, with a plain title instead of a card of its own. */
export function DeliveryCard({ ed, bare = false }: { ed: FlowEditorState; bare?: boolean }) {
  const d = ed.delivery
  const g = ed.graph
  if (!d || !g) return null
  const agent = ed.agentRow
  const own = new Set(ed.routinesList.map((r) => r.chatId))
  const chats = ed.chats.filter((c) => !own.has(c.id)).sort((a, b) => b.at - a.at)
  const fits = (scope: string) => scope === "user" || (!!agent && (scope === `agent:${agent.id}` || ed.homes.some((h) => scope === `project:${h}`)))
  const pages = ed.pages.filter((p) => fits(p.scope))
  const out = outside(g)
  const summary = [tk(`routines.tell.${d.tell}`), d.channels.map((c) => tk(`routines.channels.${c}`)).join(", ")].filter(Boolean).join(" · ")
  const addDest = () => ed.setAdding({ id: DEST, kind: "tool", x: 0, y: 0, config: { serverId: "", tool: "", args: {}, textField: "" } })
  const fields = (
      <Fields>
        <SelectField label={t("runIn.title")} description={tk(`runIn.${d.runIn === "chat" ? "pick" : d.runIn}Hint`)} options={RUN_IN.map((k) => ({ id: k, label: tk(`runIn.${k}`) }))} value={d.runIn} onChange={(v) => ed.changeDelivery((x) => { x.runIn = v as typeof x.runIn })} />
        {d.runIn === "chat" && (chats.length === 0 ? <Hint>{t("runIn.none")}</Hint> : (
          <>
            <SelectField label={t("runIn.pick")} options={chats.map((c) => ({ id: c.id, label: c.title }))} value={d.runChat} placeholder={t("runIn.pickChat")} onChange={(v) => ed.changeDelivery((x) => { x.runChat = v })} />
            {!d.runChat && <Problem>{t("runIn.pickMissing")}</Problem>}
          </>
        ))}
        <SelectField label={t("routines.when")} options={TELLS.map((k) => ({ id: k, label: tk(`routines.tell.${k}`) }))} value={d.tell} onChange={(v) => ed.changeDelivery((x) => { x.tell = v as typeof x.tell })} />
        <Stack className="gap-1.5">
          <span className="zr-field-label">{t("routines.where")}</span>
          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would add its own border and legend layout to a row of buttons; role=group names the row */}
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("routines.where")}>
            {CHANNELS.map((c) => (
              <Chip key={c} aria-pressed={d.channels.includes(c)} onClick={() => ed.changeDelivery((x) => { x.channels = x.channels.includes(c) ? x.channels.filter((y) => y !== c) : [...x.channels, c] })}>{tk(`routines.channels.${c}`)}</Chip>
            ))}
          </div>
        </Stack>
        {d.channels.includes("page") && (
          <>
            <SelectField label={t("routines.page")} options={pages.map((p) => ({ id: p.id, label: p.title }))} value={d.page} placeholder={t("routines.pagePick")} onChange={(v) => ed.changeDelivery((x) => { x.page = v })} />
            {!d.page && <Problem>{t("routines.pagePick")}</Problem>}
          </>
        )}
        <Stack className="gap-1">
          <Switch isSelected={d.urgent} onChange={(on) => ed.changeDelivery((x) => { x.urgent = on })}>{t("routines.urgent")}</Switch>
          <span className="zr-field-hint">{t("routines.urgentHint")}</span>
        </Stack>
        {out && (
          <Stack className="gap-1">
            <Switch isSelected={d.lookFirst} onChange={(on) => ed.changeDelivery((x) => { x.lookFirst = on })}>{t("routines.lookFirst")}</Switch>
            <span className="zr-field-hint">{t("routines.lookFirstHint")}</span>
          </Stack>
        )}
        <Destinations ed={ed} onAdd={addDest} />
        {out && <Hint>{t("routines.outsideNote")}</Hint>}
      </Fields>
  )
  if (bare) return <section aria-labelledby="rt-result" className="flex flex-col gap-3 border-t border-border pt-4"><Heading as="h3" id="rt-result" className="mb-0">{t("newRoutine.resultTitle")}</Heading>{fields}</section>
  return (
    <Surface as="section" className={cx("overflow-hidden", needsPage(d) && "border-warning")} aria-label={t("newRoutine.resultTitle")}>
      <div className="flex items-center gap-3 px-4 py-3">
        <Tile color="var(--color-accent)" size={36}><Send size={18} /></Tile>
        <Lines><Lines.Title>{t("newRoutine.resultTitle")}</Lines.Title><Lines.Sub>{summary}</Lines.Sub></Lines>
      </div>
      <div className="px-4 pt-1 pb-4">{fields}</div>
    </Surface>
  )
}

function Destinations({ ed, onAdd }: { ed: FlowEditorState; onAdd: () => void }) {
  const d = ed.delivery!
  if (ed.adding) return <AddDestination ed={ed} draft={ed.adding} />
  return (
    <Stack>
      <h4 className="zr-field-label m-0">{t("deliver.section")}</h4>
      {d.connectors.length > 0 && <ul className="m-0 list-none p-0">
        {d.connectors.map((c, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: connectors have no id and the same tool can be added twice
          <li key={i} className="flex items-center gap-3 py-2.5">
            <Send size={16} aria-hidden />
            <Lines>
              <Lines.Title>{ed.servers.find((s) => s.id === c.serverId)?.name ?? t("flows.noConnector")} · {c.tool}</Lines.Title>
              <Lines.Sub>{t("deliver.into", { field: c.textField })}</Lines.Sub>
            </Lines>
            <Switch isSelected={c.inThread === true} onChange={(on) => ed.changeDelivery((x) => { x.connectors[i]!.inThread = on })}>{t("deliver.inThread")}</Switch>
            <Button variant="ghost" size="sm" className="zr-icon-button" aria-label={t("deliver.remove", { tool: c.tool })} onPress={() => ed.changeDelivery((x) => { x.connectors.splice(i, 1) })}><Trash size={16} aria-hidden /></Button>
          </li>
        ))}
      </ul>}
      {d.connectors.length < MAX_DESTINATIONS && (
        <div className="flex items-center justify-between gap-3 phone:flex-wrap">
          <span className="zr-field-hint min-w-0 flex-1 phone:basis-48">{t("deliver.addHint")}</span>
          <Button variant="secondary" size="sm" className="flex-none whitespace-nowrap" onPress={onAdd}>{t("deliver.choose")}</Button>
        </div>
      )}
      <Hint>{t("deliver.hint")}</Hint>
    </Stack>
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
    <Surface as={Fields} className="border-accent-line p-4">
      <Heading as="h4" className="mb-0">{t("deliver.add")}</Heading>
      <ToolPicker ed={ed} n={draft} need="post" apply={apply} />
      {tool && (texts.length === 0 ? <Problem>{t("deliver.noText")}</Problem> : (
        <SelectField label={t("deliver.field")} description={t("deliver.fieldHint")} options={texts.map((f) => ({ id: f, label: f }))} value={chosen || null} placeholder={t("deliver.fieldPick")} onChange={(v) => apply((c) => { c.textField = v })} />
      ))}
      {tool && chosen !== "" && (
        <>
          <ArgsForm ed={ed} id={DEST} serverId={text(draft, "serverId")} tool={text(draft, "tool")} args={args} omit={chosen} onArgs={(a) => apply((c) => { c.args = a })} sources={[]} />
          <Hint>{t("deliver.preview", { tool: tool.name, field: chosen })}</Hint>
        </>
      )}
      <TestResult result={ed.tests[DEST]} />
      <div className="flex justify-end gap-2">
        <Button size="sm" onPress={() => { ed.setAdding(null); ed.clearTest(DEST) }}>{t("deliver.back")}</Button>
        {/* A new routine tests its destinations once made. */}
        <Button variant="secondary" size="sm" isDisabled={!ready || ed.isNew} onPress={() => void ed.testDestination()}>{t("deliver.test")}</Button>
        <Button variant="primary" size="sm" isDisabled={!ready} onPress={() => {
          const c = draft.config
          const dest: Destination = { serverId: c.serverId as string, tool: c.tool as string, args: c.args as Record<string, unknown>, textField: c.textField as string }
          ed.clearTest(DEST); ed.setAdding(null)
          ed.changeDelivery((x) => { x.connectors.push(dest) })
        }}>{t("deliver.addThis")}</Button>
      </div>
    </Surface>
  )
}
