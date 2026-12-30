// A routine's steps (spec 013) as a page: one path from what starts it, through its steps, to where the
// result goes (or the steps as a flow on the canvas), and either Save (a routine that exists) or Create (a new one, whose
// foot says what is still missing and goes there).
import { read, write } from "../../../platform/local-store"
import { Button, Dialog, Field, Page, Segmented, Skeleton, cx, SelectField } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { Check, Info, Sliders } from "@zorel/icons"
import { useRef, useState, type ReactNode } from "react"
import { useNavigate, useParams, useSearchParams } from "react-router"
import { Crumbs } from "../../../shell/crumbs"
import { useShortcut, useShortcutLabel } from "../../../shell/shortcuts"
import { TopBar } from "../../../shell/top-bar"
import { useAround } from "../data"
import { CanvasView } from "./canvas-view"
import { DeliveryCard, DeliveryFields, RESULT } from "./delivery-card"
import { missing, title } from "./kinds"
import { node as nodeOf, trigger } from "./model"
import { PathLine, StepList } from "./step-list"
import type { Todo } from "./draft"
import { useFlowEditor, type FlowEditorState } from "./use-flow-editor"
import { newAgentHref } from "../../agents/new-agent/new-agent-host"
import { m } from "../messages"
import { Empty, Heading, RoutinePage } from "../parts"
import { agentOptions } from "../../../components/agent-options"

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

/** The name and the agent of a new routine, side by side. */
function DraftFields({ ed, fixed, shake }: { ed: FlowEditorState; fixed: boolean; shake: number }) {
  const { state } = useAround()
  const agents = state.kind === "ready" ? state.data.agents.filter((a) => a.archivedAt === null && !a.builtin) : []
  const unnamed = ed.tried && ed.name.trim() === ""
  return (
    <div className={cx("grid items-start gap-4", !fixed && "grid-cols-[minmax(0,1fr)_minmax(0,15rem)] phone:grid-cols-1")}>
      <Field label={t("routines.name")} placeholder={t("routines.namePlaceholder")} value={ed.name} onChange={ed.setName} autoFocus shake={shake} {...(unnamed && { error: t("newRoutine.todo.name") })} />
      {!fixed && <SelectField label={t("routines.agent")} options={agentOptions(agents)} value={ed.agent || null} onChange={ed.setAgent} />}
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
  const page = useRef<HTMLElement>(null)
  const around = state.kind === "ready" ? state.data : undefined
  const day = query.get("day")
  const minutes = query.get("minutes")
  const starter = !id && query.get("starter") === "monday"
  const ed = useFlowEditor({
    id,
    openFirst: !flowView,
    starter: starter ? { name: t("routines.starterTitle"), prompt: t("routines.starterPrompt") } : undefined,
    agent: query.get("agent") ?? undefined,
    slot: day !== null && minutes !== null ? { day: Number(day), minutes: Number(minutes) } : undefined,
    routines: around?.routines ?? [],
    agents: around?.agents ?? []
  })
  const [refusals, setRefusals] = useState(0)
  /** Goes to what is still missing: its card on the path, or the name. */
  const showMissing = () => {
    const todo = ed.todo
    if (!todo) return
    const place = todo.kind === "step" ? todo.node : todo.kind === "past" || todo.kind === "pickDay" ? ed.graph && trigger(ed.graph)?.id : todo.kind === "pick" || todo.kind === "destination" ? RESULT : undefined
    setRefusals((n) => n + 1)
    if (flowView && (!place || place === RESULT)) setSettings(true)
    else if (place) ed.setOpen(place)
    else page.current?.querySelector("input")?.focus()
  }
  // Create is never a dead button: with something missing, it says what and goes there.
  const create = async () => {
    showMissing()
    const made = await ed.create()
    if (made) go(`/routines/${made}`, { replace: true })
  }
  // Mod+Enter creates a new routine from anywhere on the page, its settings dialog included.
  useShortcut("submit", () => void create(), { enabled: ed.isNew })
  const keycap = useShortcutLabel()
  const pickView = (v: string) => { ed.setOpen(null); setFlowView(v === "flow"); write(VIEW, v === "flow" ? "1" : "0") }
  const bar = (name: string, actions?: ReactNode, /** How the draft stands, beside its name. */ note?: string) => (
    <TopBar title={`${t("routines.title")} / ${name}`} back={{ label: t("flows.back"), onPress: () => go("/routines") }} crumbs={<Crumbs><Crumbs.Link onPress={() => go("/routines")}>{t("routines.title")}</Crumbs.Link><Crumbs.Current>{name}</Crumbs.Current>{note && <span className="ml-1.5 truncate text-small text-fg-muted phone:sr-only @max-[900px]/topbar:sr-only" role="status">{note}</span>}</Crumbs>}>{actions}</TopBar>
  )
  const untitled = bar(id ? t("flows.title") : t("routines.new"))

  if (!around && state.kind !== "failed") return <RoutinePage>{untitled}<Skeleton rows={4} label={t("common.loading")} /></RoutinePage>
  if (ed.loadFailed || state.kind === "failed") return <RoutinePage>{untitled}<Empty role="alert"><h2>{t("notFound.title")}</h2></Empty></RoutinePage>
  if (ed.isNew && around?.agents.every((a) => a.archivedAt !== null || a.builtin)) return <RoutinePage>{untitled}<Empty><h2>{t("routines.noAgents")}</h2><p className="text-fg-muted">{t("routines.emptyHint")}</p><Button variant="primary" size="sm" onPress={() => go(newAgentHref())}>{t("nav.newAgent")}</Button></Empty></RoutinePage>
  const g = ed.graph
  if (!g) return <RoutinePage>{untitled}<Skeleton rows={4} label={t("common.loading")} /></RoutinePage>

  const routine = around?.routines.find((r) => r.id === id)
  const problem = ed.blocked
  const ready = ed.todo === undefined && !ed.busy
  const status = ed.dirty ? t("flows.unsaved") : ed.version !== null ? t("flows.savedVersion", { n: ed.version }) : t("flows.notSaved")

  return (
    <RoutinePage className="gap-0 overflow-hidden p-0">
      {bar(ed.isNew ? t("routines.new") : routine?.name ?? t("flows.title"), (
        <>
          <Segmented label={t("flows.canvas.view")} options={[{ id: "list", label: t("flows.canvas.list") }, { id: "flow", label: t("flows.canvas.flow") }]} value={flowView ? "flow" : "list"} onChange={pickView} />
          {flowView && <Button variant="secondary" aria-label={t("flows.settings")} onPress={() => setSettings(true)}><Sliders size={16} aria-hidden /><span className="@max-[900px]/topbar:hidden">{t("flows.settings")}</span></Button>}
          {ed.isNew ? (
            <>
              <Button className="phone:hidden" onPress={() => go("/routines")}>{t("common.cancel")}</Button>
              <Button variant="primary" isDisabled={ed.busy} onPress={() => void create()}>{t("routines.create")}</Button>
            </>
          ) : (
            <>
              {ed.dirty && <Button onPress={ed.discard}>{t("flows.discard")}</Button>}
              <Button variant="primary" isDisabled={problem} onPress={() => void ed.save()}>{t("common.save")}</Button>
            </>
          )}
        </>
      ), ed.isNew ? undefined : status)}
      {ed.restored && (
        <div className={NOTICE} role="status">
          <span className="flex-1">{ed.isNew ? t("newRoutine.restored") : t("flows.restored")}</span>
          <Button variant="secondary" onPress={ed.isNew ? ed.startOver : ed.discard}>{ed.isNew ? t("newRoutine.startOver") : t("flows.discard")}</Button>
        </div>
      )}
      {ed.failure && !ed.failure.node && (
        <div className={cx(NOTICE, "bg-wait-soft text-warning")} role="alert">
          <span className="flex-1">{ed.failure.message}</span>
          {ed.failure.conflict && <Button variant="secondary" size="sm" onPress={ed.reload}>{t("flows.reload")}</Button>}
        </div>
      )}
      {starter && !ed.restored && around && <div className={NOTICE} role="note">{t("routines.starterConfirm", { zone: around.timeZone ?? "?" })}</div>}
      <div className="min-h-0 flex-1 overflow-auto">
        {flowView ? <CanvasView ed={ed} g={g} /> : (
          <Page ref={page} list className="gap-0 phone:gap-0">
            {ed.isNew && <div className="pb-6"><DraftFields ed={ed} fixed={query.get("agent") !== null} shake={refusals} /></div>}
            <StepList ed={ed} g={g} />
            <PathLine />
            <DeliveryCard ed={ed} />
          </Page>
        )}
      </div>
      {ed.isNew && (
        <footer className="flex min-h-10 flex-none items-center justify-between gap-3 border-t border-border px-(--page-pad) py-1.5 text-small">
          {ed.todo ? (
            <button type="button" className={cx("-ml-2 inline-flex min-h-(--control-h-sm) min-w-0 cursor-default items-center gap-2 rounded-control-sm border-0 bg-transparent px-2 text-start transition-colors duration-(--dur-fast) [font:inherit] hover:bg-hover motion-reduce:transition-none", ed.tried ? "text-warning" : "text-fg-muted")} onClick={showMissing}>
              <Info size={16} aria-hidden className="flex-none" /><span className="min-w-0 truncate">{todoText(ed, ed.todo)}</span>
            </button>
          ) : ready && <span className="inline-flex items-center gap-2 text-success"><Check size={16} aria-hidden />{m("ready")}</span>}
          <span className="ms-auto flex-none text-fg-dim phone:hidden">{keycap("submit")}</span>
        </footer>
      )}
      <Dialog title={t("flows.settings")} isOpen={settings} onClose={() => setSettings(false)} closeLabel={t("common.close")}>
        {ed.isNew && <DraftFields ed={ed} fixed={query.get("agent") !== null} shake={refusals} />}
        <section aria-labelledby="rt-result" className="flex flex-col gap-4 border-t border-border pt-4 first:border-t-0 first:pt-0">
          <Heading as="h3" id="rt-result" className="mb-0">{t("newRoutine.resultTitle")}</Heading>
          <DeliveryFields ed={ed} />
        </section>
      </Dialog>
    </RoutinePage>
  )
}

