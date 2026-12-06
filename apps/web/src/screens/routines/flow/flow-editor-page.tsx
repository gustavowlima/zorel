// A routine's steps (spec 013) as a page: the steps as a vertical path or as a flow on the canvas, where the result goes,
// and either Save (a routine that exists) or Create (a new one, with its checklist of what is still missing).
import { read, write } from "../../../platform/local-store"
import { Button, Dialog, Field, Page, Segmented, Select, Skeleton } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { ArrowLeft, CircleAlert, Clock, Settings } from "lucide-react"
import { useState } from "react"
import { Link, useNavigate, useParams, useSearchParams } from "react-router"
import { useShortcut, useShortcutLabel } from "../../../shell/shortcuts"
import { useAround } from "../data"
import { CanvasView } from "./canvas-view"
import { DeliveryCard } from "./delivery-card"
import { detail, missing, title } from "./kinds"
import { node as nodeOf, trigger } from "./model"
import { StepList } from "./step-list"
import type { Todo } from "./draft"
import { useFlowEditor, type FlowEditorState } from "./use-flow-editor"
import { newAgentHref } from "../../agents/new-agent/new-agent-host"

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

function DraftCard({ ed, fixed }: { ed: FlowEditorState; fixed: boolean }) {
  const { state } = useAround()
  const agents = state.kind === "ready" ? state.data.agents.filter((a) => a.archivedAt === null && !a.builtin) : []
  return (
    <div className="rt-card rt-stack rt-draft">
      <Field label={t("routines.name")} placeholder={t("routines.namePlaceholder")} value={ed.name} onChange={ed.setName} autoFocus />
      {!fixed && (
        <div className="rt-stack">
          <span className="zr-field-label">{t("routines.agent")}</span>
          <Select label={t("routines.agent")} options={agents.map((a) => ({ id: a.id, label: a.name }))} value={ed.agent || null} onChange={ed.setAgent} />
        </div>
      )}
    </div>
  )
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
  const back = <Link className="rt-back" to="/routines"><ArrowLeft size={16} aria-hidden /> {t("flows.back")}</Link>

  if (!around && state.kind !== "failed") return <section className="rt-page">{back}<Skeleton rows={4} label={t("common.loading")} /></section>
  if (ed.loadFailed || state.kind === "failed") return <section className="rt-page">{back}<div role="alert" className="rt-empty"><h2>{t("notFound.title")}</h2></div></section>
  if (ed.isNew && around && around.agents.every((a) => a.archivedAt !== null || a.builtin)) return <section className="rt-page">{back}<div className="rt-empty"><h2>{t("routines.noAgents")}</h2><p className="rt-muted">{t("routines.emptyHint")}</p><Button variant="primary" size="sm" onPress={() => go(newAgentHref())}>{t("nav.newAgent")}</Button></div></section>
  const g = ed.graph
  if (!g) return <section className="rt-page">{back}<Skeleton rows={4} label={t("common.loading")} /></section>

  const routine = around?.routines.find((r) => r.id === id)
  const problem = ed.blocked
  const ready = ed.todo === undefined && !ed.busy
  const status = ed.dirty ? t("flows.unsaved") : ed.version !== null ? t("flows.savedVersion", { n: ed.version }) : t("flows.notSaved")
  const touched = ed.tried || (ed.isNew && (ed.name !== "" || ed.dirty))
  const trig = trigger(g)
  const summary = [trig ? detail(trig, ed.servers) : "", ed.delivery?.connectors.length ? t("newRoutine.summary.posts", { tools: ed.delivery.connectors.map((c) => c.tool).join(", ") }) : ""].filter(Boolean).join(" ")

  return (
    <section className="rt-page rt-editor">
      <header className="rt-header">
        {back}
        <h1>{ed.isNew ? t("routines.new") : routine?.name ?? t("flows.title")}</h1>
        <Segmented label={t("flows.canvas.view")} options={[{ id: "list", label: t("flows.canvas.list") }, { id: "flow", label: t("flows.canvas.flow") }]} value={flowView ? "flow" : "list"} onChange={pickView} />
        {flowView && <Button variant="secondary" size="sm" onPress={() => setSettings(true)}><Settings size={14} aria-hidden /> {t("flows.settings")}</Button>}
        {ed.isNew ? (
          <>
            <Button variant="ghost" size="sm" onPress={() => go("/routines")}>{t("common.cancel")}</Button>
            <Button variant="primary" size="sm" isDisabled={ed.busy || ed.name.trim() === "" || !ed.agent} onPress={() => void create()}>{t("routines.create")}</Button>
          </>
        ) : (
          <>
            <span className="rt-muted" role="status">{status}</span>
            {ed.dirty && <Button variant="ghost" size="sm" onPress={ed.discard}>{t("flows.discard")}</Button>}
            <Button variant="primary" size="sm" isDisabled={problem} onPress={() => void ed.save()}>{t("common.save")}</Button>
          </>
        )}
      </header>
      {ed.restored && (
        <div className="rt-notice" role="status">
          <span>{ed.isNew ? t("newRoutine.restored") : t("flows.restored")}</span>
          <Button variant="secondary" size="sm" onPress={ed.isNew ? ed.startOver : ed.discard}>{ed.isNew ? t("newRoutine.startOver") : t("flows.discard")}</Button>
        </div>
      )}
      {ed.failure && !ed.failure.node && (
        <div className="rt-notice rt-notice-warn" role="alert">
          <span>{ed.failure.message}</span>
          {ed.failure.conflict && <Button variant="secondary" size="sm" onPress={ed.reload}>{t("flows.reload")}</Button>}
        </div>
      )}
      <div className="rt-editor-body">
        {flowView ? <CanvasView ed={ed} g={g} /> : (
          <Page className="rt-column">
            {ed.isNew && <DraftCard ed={ed} fixed={query.get("agent") !== null} />}
            <StepList ed={ed} g={g} />
            <DeliveryCard ed={ed} />
          </Page>
        )}
      </div>
      {ed.isNew && (
        <footer className="rt-foot">
          {ed.todo && touched ? (
            <button type="button" className="rt-todo" onClick={() => ed.todo?.kind === "step" && ed.setOpen(ed.todo.node)}>
              <CircleAlert size={14} aria-hidden /> {todoText(ed, ed.todo)}
            </button>
          ) : <span className="rt-muted"><Clock size={14} aria-hidden /> {summary}</span>}
          {ready && <span className="rt-dim">{keycap("submit")}</span>}
        </footer>
      )}
      <Dialog title={t("flows.settings")} isOpen={settings} onClose={() => setSettings(false)} width={640}>
        {ed.isNew && <DraftCard ed={ed} fixed={query.get("agent") !== null} />}
        <DeliveryCard ed={ed} />
        <div className="rt-row-end"><Button variant="secondary" onPress={() => setSettings(false)}>{t("common.close")}</Button></div>
      </Dialog>
    </section>
  )
}

