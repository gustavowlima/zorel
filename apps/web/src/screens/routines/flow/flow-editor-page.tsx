// A routine's steps (spec 013) as a page: the steps as a vertical path or as a flow on the canvas, where the result goes,
// and either Save (a routine that exists) or Create (a new one, with its checklist of what is still missing).
import { read, write } from "../../../platform/local-store"
import { Button, Dialog, DialogActions, Field, Page, Segmented, Skeleton, cx, SelectField } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { ErrorIcon, Clock, Sliders } from "@zorel/icons"
import { useState, type ReactNode } from "react"
import { useNavigate, useParams, useSearchParams } from "react-router"
import { Crumbs } from "../../../shell/crumbs"
import { useShortcut, useShortcutLabel } from "../../../shell/shortcuts"
import { TopBar } from "../../../shell/top-bar"
import { useAround } from "../data"
import { CanvasView } from "./canvas-view"
import { DeliveryCard } from "./delivery-card"
import { detail, missing, title } from "./kinds"
import { node as nodeOf, trigger } from "./model"
import { StepList } from "./step-list"
import type { Todo } from "./draft"
import { useFlowEditor, type FlowEditorState } from "./use-flow-editor"
import { newAgentHref } from "../../agents/new-agent/new-agent-host"
import { Empty, Fields, RoutinePage, Surface } from "../parts"

/** A notice over the steps: what was restored, or what the engine refused. */
const NOTICE = "flex flex-none items-center gap-3 border-b border-border px-(--page-pad) py-2 text-small text-fg-secondary"

const VIEW = "zorel.routines.stepsFlow"
const stored = (): boolean => read(VIEW) === "1"

/** What the checklist says is still missing, in words. */
function todoText(ed: Pick<FlowEditorState, "graph">, todo: Todo): string {
  switch (todo.kind) {
    case "destination": return t("newRoutine.todo.destination")
    case "name": return t("newRoutine.todo.name")
    case "agent": return t("newRoutine.todo.agent")
    case "past": return t("newRoutine.past")
    case "pick": return todo.pick === "page" ? t("routines.pagePick") : t("runIn.pickMissing")
    case "pickDay": return t("newRoutine.pickDay")
    case "other": return todo.message
    case "step": {
      if (todo.node === "trigger") {
        if (todo.field === "serverId") return t("newRoutine.todo.connector")
        if (todo.field === "tool") return t("newRoutine.todo.tool")
        return todo.field ? t("newRoutine.todo.field") : todo.message
      }
      const n = ed.graph ? nodeOf(ed.graph, todo.node) : undefined
      return `${n ? title(n) : ""}: ${(todo.field ? missing(todo.field) : undefined) ?? todo.message}`
    }
  }
}

/** The name and the agent of a new routine. `bare`: inside a dialog, with no card around. */
function DraftCard({ ed, fixed, bare = false }: { ed: FlowEditorState; fixed: boolean; bare?: boolean }) {
  const { state } = useAround()
  const agents = state.kind === "ready" ? state.data.agents.filter((a) => a.archivedAt === null && !a.builtin) : []
  const fields = (
    <Fields>
      <Field label={t("routines.name")} placeholder={t("routines.namePlaceholder")} value={ed.name} onChange={ed.setName} autoFocus />
      {!fixed && (
        <SelectField label={t("routines.agent")} options={agents.map((a) => ({ id: a.id, label: a.name }))} value={ed.agent || null} onChange={ed.setAgent} />
      )}
    </Fields>
  )
  return bare ? fields : <Surface className="p-4">{fields}</Surface>
}

export function FlowEditorPage() {
  const { id } = useParams()
  const [query] = useSearchParams()
  const go = useNavigate()
  const { state } = useAround()
  const [flowView, setFlowView] = useState(stored)
  const [settings, setSettings] = useState(false)
  const around = state.kind === "ready" ? state.data : undefined
  const day = query.get("day")
  const minutes = query.get("minutes")
  const ed = useFlowEditor({
    id,
    agent: query.get("agent") ?? undefined,
    slot: day !== null && minutes !== null ? { day: Number(day), minutes: Number(minutes) } : undefined,
    routines: around?.routines ?? [],
    agents: around?.agents ?? []
  })
  const create = async () => { const made = await ed.create(); if (made) go(`/routines/${made}`, { replace: true }) }
  // Mod+Enter creates a new routine from anywhere on the page, its settings dialog included.
  useShortcut("submit", () => void create(), { enabled: ed.isNew })
  const keycap = useShortcutLabel()
  const pickView = (v: string) => { setFlowView(v === "flow"); write(VIEW, v === "flow" ? "1" : "0") }
  const bar = (name: string, actions?: ReactNode) => (
    <TopBar title={`${t("routines.title")} / ${name}`} back={{ label: t("flows.back"), onPress: () => go("/routines") }} crumbs={<Crumbs><Crumbs.Link onPress={() => go("/routines")}>{t("routines.title")}</Crumbs.Link><Crumbs.Current>{name}</Crumbs.Current></Crumbs>}>{actions}</TopBar>
  )
  const untitled = bar(id ? t("flows.title") : t("routines.new"))

  if (!around && state.kind !== "failed") return <RoutinePage>{untitled}<Skeleton rows={4} label={t("common.loading")} /></RoutinePage>
  if (ed.loadFailed || state.kind === "failed") return <RoutinePage>{untitled}<Empty role="alert"><h2>{t("notFound.title")}</h2></Empty></RoutinePage>
  if (ed.isNew && around && around.agents.every((a) => a.archivedAt !== null || a.builtin)) return <RoutinePage>{untitled}<Empty><h2>{t("routines.noAgents")}</h2><p className="text-fg-muted">{t("routines.emptyHint")}</p><Button variant="primary" size="sm" onPress={() => go(newAgentHref())}>{t("nav.newAgent")}</Button></Empty></RoutinePage>
  const g = ed.graph
  if (!g) return <RoutinePage>{untitled}<Skeleton rows={4} label={t("common.loading")} /></RoutinePage>

  const routine = around?.routines.find((r) => r.id === id)
  const problem = ed.blocked
  const ready = ed.todo === undefined && !ed.busy
  const status = ed.dirty ? t("flows.unsaved") : ed.version !== null ? t("flows.savedVersion", { n: ed.version }) : t("flows.notSaved")
  const touched = ed.tried || (ed.isNew && (ed.name !== "" || ed.dirty || ed.restored))
  const trig = trigger(g)
  const summary = [trig ? detail(trig, ed.servers) : "", ed.delivery?.connectors.length ? t("newRoutine.summary.posts", { tools: ed.delivery.connectors.map((c) => c.tool).join(", ") }) : ""].filter(Boolean).join(" ")

  return (
    <RoutinePage className="gap-0 overflow-hidden p-0">
      {bar(ed.isNew ? t("routines.new") : routine?.name ?? t("flows.title"), (
        <>
          {!ed.isNew && <span className="truncate text-small text-fg-muted @max-[900px]/topbar:sr-only" role="status">{status}</span>}
          <Segmented label={t("flows.canvas.view")} options={[{ id: "list", label: t("flows.canvas.list") }, { id: "flow", label: t("flows.canvas.flow") }]} value={flowView ? "flow" : "list"} onChange={pickView} />
          {flowView && <Button variant="secondary" aria-label={t("flows.settings")} onPress={() => setSettings(true)}><Sliders size={16} aria-hidden /><span className="@max-[900px]/topbar:hidden">{t("flows.settings")}</span></Button>}
          {ed.isNew ? (
            <>
              <Button variant="ghost" onPress={() => go("/routines")}>{t("common.cancel")}</Button>
              <Button variant="primary" isDisabled={ed.busy || ed.name.trim() === "" || !ed.agent} onPress={() => void create()}>{t("routines.create")}</Button>
            </>
          ) : (
            <>
              {ed.dirty && <Button variant="ghost" onPress={ed.discard}>{t("flows.discard")}</Button>}
              <Button variant="primary" isDisabled={problem} onPress={() => void ed.save()}>{t("common.save")}</Button>
            </>
          )}
        </>
      ))}
      {ed.restored && (
        <div className={NOTICE} role="status">
          <span className="flex-1">{ed.isNew ? t("newRoutine.restored") : t("flows.restored")}</span>
          <Button variant="secondary" size="sm" onPress={ed.isNew ? ed.startOver : ed.discard}>{ed.isNew ? t("newRoutine.startOver") : t("flows.discard")}</Button>
        </div>
      )}
      {ed.failure && !ed.failure.node && (
        <div className={cx(NOTICE, "bg-wait-soft text-warning")} role="alert">
          <span className="flex-1">{ed.failure.message}</span>
          {ed.failure.conflict && <Button variant="secondary" size="sm" onPress={ed.reload}>{t("flows.reload")}</Button>}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        {flowView ? <CanvasView ed={ed} g={g} /> : (
          <Page className="gap-4">
            {ed.isNew && <DraftCard ed={ed} fixed={query.get("agent") !== null} />}
            <StepList ed={ed} g={g} />
            <DeliveryCard ed={ed} />
          </Page>
        )}
      </div>
      {ed.isNew && (
        <footer className="flex flex-none items-center justify-between gap-3 border-t border-border px-(--page-pad) py-3 text-small">
          {ed.todo && touched ? (
            <button type="button" className="inline-flex items-center gap-2 border-0 bg-transparent text-warning [font:inherit]" onClick={() => { if (ed.todo?.kind === "step") ed.setOpen(ed.todo.node); else if (flowView) setSettings(true) }}>
              <ErrorIcon size={16} aria-hidden /> {todoText(ed, ed.todo)}
            </button>
          ) : <span className="inline-flex items-center gap-2 text-fg-muted"><Clock size={16} aria-hidden className="flex-none" /> {summary}</span>}
          {ready && <span className="text-fg-dim">{keycap("submit")}</span>}
        </footer>
      )}
      <Dialog title={t("flows.settings")} isOpen={settings} onClose={() => setSettings(false)}>
        {ed.isNew && <DraftCard ed={ed} fixed={query.get("agent") !== null} bare />}
        <DeliveryCard ed={ed} bare />
        <DialogActions><Button variant="secondary" onPress={() => setSettings(false)}>{t("common.close")}</Button></DialogActions>
      </Dialog>
    </RoutinePage>
  )
}

