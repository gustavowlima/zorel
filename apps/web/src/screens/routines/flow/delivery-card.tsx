// Where a routine's result goes (apps/desktop routines/flow/delivery.rs), as the last card of its path: when you're told,
// where (a notification, Telegram, a page it keeps up to date), where the runs happen, urgent, look first; and up to
// three connector destinations (a write tool that takes text, its text input taking the result).
import { Button, IconButton, Select, SelectField, SettingRow, Switch } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { Check, Send, Trash } from "@zorel/icons"
import { tk } from "../i18n"
import { Chip, Fields, Heading, Lines, Problem, Stack, Surface } from "../parts"
import { ArgsForm } from "./args-form"
import { CHANNELS, MAX_DESTINATIONS, needsPage, RUN_IN, TELLS, type Delivery, type Destination } from "./delivery"
import { outside, type FlowEditorState } from "./use-flow-editor"
import { text, type Node } from "./model"
import { textFieldOf } from "./rules"
import { PathCard } from "./step-list"
import { TestResult } from "./test-result"
import { Hint, ToolPicker } from "./tool-picker"

const DEST = "dest"

/** The place on the path (`ed.open`) that is the result's, not a step's. */
export const RESULT = "result"

/** Where the result goes: when you're told and how, in a line. */
export const deliveryLine = (d: Delivery) => [tk(`routines.tell.${d.tell}`), d.channels.map((c) => tk(`routines.channels.${c}`)).join(", ")].filter(Boolean).join(" · ")

/** What the delivery still waits for, in words. */
export const deliveryMissing = (d: Delivery): string | undefined => (needsPage(d) ? t(d.channels.includes("page") && !d.page ? "routines.pagePick" : "runIn.pickMissing") : undefined)

/** The result's settings, a row each, then the connectors it is sent to. */
export function DeliveryFields({ ed }: { ed: FlowEditorState }) {
  const d = ed.delivery
  const g = ed.graph
  if (!d || !g) return null
  const agent = ed.agentRow
  const own = new Set(ed.routinesList.map((r) => r.chatId))
  const chats = ed.chats.filter((c) => !own.has(c.id)).sort((a, b) => b.at - a.at)
  const fits = (scope: string) => scope === "user" || (!!agent && (scope === `agent:${agent.id}` || ed.homes.some((h) => scope === `project:${h}`)))
  const pages = ed.pages.filter((p) => fits(p.scope))
  const out = outside(g)
  const addDest = () => ed.setAdding({ id: DEST, kind: "tool", x: 0, y: 0, config: { serverId: "", tool: "", args: {}, textField: "" } })
  return (
    <div className="flex flex-col [&_.zr-set-text]:basis-40 *:py-4 *:first:pt-0 *:last:pb-0 [&>*+*]:border-t [&>*+*]:border-border">
      <SettingRow title={t("routines.when")} control={<Select label={t("routines.when")} options={TELLS.map((k) => ({ id: k, label: tk(`routines.tell.${k}`) }))} value={d.tell} onChange={(v) => ed.changeDelivery((x) => { x.tell = v as typeof x.tell })} />} />
      <SettingRow title={t("routines.where")} control={
        // biome-ignore lint/a11y/useSemanticElements: a fieldset would add its own border and legend layout to a row of buttons; role=group names the row
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("routines.where")}>
          {CHANNELS.map((c) => {
            const on = d.channels.includes(c)
            return <Chip key={c} aria-pressed={on} onClick={() => ed.changeDelivery((x) => { x.channels = on ? x.channels.filter((y) => y !== c) : [...x.channels, c] })}>{on && <Check size={14} aria-hidden />}{tk(`routines.channels.${c}`)}</Chip>
          })}
        </div>
      } />
      {d.channels.includes("page") && (
        <SettingRow title={t("routines.page")} {...(!d.page && { hint: t("routines.pagePick"), tone: "warning" as const })} control={<Select label={t("routines.page")} options={pages.map((p) => ({ id: p.id, label: p.title }))} value={d.page} placeholder={t("routines.pagePick")} onChange={(v) => ed.changeDelivery((x) => { x.page = v })} />} />
      )}
      <SettingRow title={t("runIn.title")} hint={tk(`runIn.${d.runIn === "chat" ? "pick" : d.runIn}Hint`)} control={<Select label={t("runIn.title")} options={RUN_IN.map((k) => ({ id: k, label: tk(`runIn.${k}`) }))} value={d.runIn} onChange={(v) => ed.changeDelivery((x) => { x.runIn = v as typeof x.runIn })} />} />
      {d.runIn === "chat" && (
        <SettingRow title={t("runIn.pick")} {...(chats.length === 0 ? { hint: t("runIn.none") } : !d.runChat && { hint: t("runIn.pickMissing"), tone: "warning" as const })}
          control={chats.length > 0 && <Select label={t("runIn.pick")} options={chats.map((c) => ({ id: c.id, label: c.title }))} value={d.runChat} placeholder={t("runIn.pickChat")} onChange={(v) => ed.changeDelivery((x) => { x.runChat = v })} />} />
      )}
      <SettingRow title={t("routines.urgent")} hint={t("routines.urgentHint")} control={<Switch aria-label={t("routines.urgent")} isSelected={d.urgent} onChange={(on) => ed.changeDelivery((x) => { x.urgent = on })}>{""}</Switch>} />
      {out && <SettingRow title={t("routines.lookFirst")} hint={t("routines.lookFirstHint")} control={<Switch aria-label={t("routines.lookFirst")} isSelected={d.lookFirst} onChange={(on) => ed.changeDelivery((x) => { x.lookFirst = on })}>{""}</Switch>} />}
      <Destinations ed={ed} onAdd={addDest} />
      {out && <Hint>{t("routines.outsideNote")}</Hint>}
    </div>
  )
}

/** The last card of the path: where the result goes. */
export function DeliveryCard({ ed }: { ed: FlowEditorState }) {
  if (!ed.delivery) return null
  const lacks = deliveryMissing(ed.delivery)
  return (
    <PathCard
      tile={<span aria-hidden className="grid size-8 flex-none place-items-center rounded-item bg-control text-fg-secondary"><Send size={16} /></span>}
      name={t("newRoutine.resultTitle")}
      sub={lacks ?? deliveryLine(ed.delivery)}
      flagged={lacks !== undefined}
      open={ed.open === RESULT}
      onToggle={() => ed.setOpen(ed.open === RESULT ? null : RESULT)}
    >
      <DeliveryFields ed={ed} />
    </PathCard>
  )
}

function Destinations({ ed, onAdd }: { ed: FlowEditorState; onAdd: () => void }) {
  const d = ed.delivery!
  if (ed.adding) return <AddDestination ed={ed} draft={ed.adding} />
  return (
    <Stack>
      <SettingRow className="min-h-0 py-0 phone:py-0" title={t("deliver.section")} hint={`${t("deliver.addHint")} ${t("deliver.hint")}`}
        control={d.connectors.length < MAX_DESTINATIONS && <Button variant="secondary" size="sm" onPress={onAdd}>{t("deliver.choose")}</Button>} />
      {d.connectors.length > 0 && <ul className="m-0 list-none divide-y divide-border p-0">
        {d.connectors.map((c, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: connectors have no id and the same tool can be added twice
          <li key={i} className="flex flex-wrap items-center gap-3 py-2.5">
            <Send size={16} aria-hidden className="flex-none text-fg-muted" />
            <Lines className="basis-40">
              <Lines.Title>{ed.servers.find((s) => s.id === c.serverId)?.name ?? t("flows.noConnector")} · {c.tool}</Lines.Title>
              <Lines.Sub>{t("deliver.into", { field: c.textField })}</Lines.Sub>
            </Lines>
            <Switch isSelected={c.inThread === true} onChange={(on) => ed.changeDelivery((x) => { x.connectors[i]!.inThread = on })}>{t("deliver.inThread")}</Switch>
            <IconButton icon={Trash} label={t("deliver.remove", { tool: c.tool })} onPress={() => ed.changeDelivery((x) => { x.connectors.splice(i, 1) })} />
          </li>
        ))}
      </ul>}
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
