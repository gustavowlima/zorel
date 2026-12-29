// Templates and manual agents can be created directly or collected alongside AI suggestions for review.
import type { DraftedAgent, TemplateCategory } from "@zorel/client"
import { t } from "@zorel/i18n"
import { AgentFace, Button, Dialog, HUES, IconButton, Note } from "@zorel/ui"
import { Bolt, ChevronLeft, Close, Plus } from "@zorel/icons"
import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../../engine"
import { useShell } from "../../../shell/store"
import { useShortcut } from "../../../shell/shortcuts"
import { useResource } from "../../../state/resource"
import { connectedOf, CATALOG } from "../../settings/sections-b/rules/connectors"
import { placeInChat, placeInProject } from "../data"
import { ReviewList, type Candidate } from "./review-list"
import { TEAM_MAX, builderModel } from "../rules"
import { useAgentImport } from "../transfer"
import { refusal } from "../ui"
import { Body, Foot, MODAL, Panel } from "./parts"
import { AgentForm, PlaceField, type Connector } from "./agent-form"
import { Browse } from "./browse"
import { applyOne, blankFields, canCreate, changedKeys, connectorOf, connectorsFor, createPayload, emptySources, fieldsOfDraft, fieldsOfTemplate, lockedOf, mergeDraft, type FieldKey, type Fields, type Sources, type TemplateView } from "./rules"
import type { AgentRequest } from "./request"
import { useDraft } from "./use-draft"
import "./new-agent.css"

export interface Place {
  kind: "chat" | "project"
  id: string
  /** "# general" or the project's name. */
  name: string
}

type Step = { kind: "ai" } | { kind: "list" } | { kind: "edit"; item: Candidate } | { kind: "browse" } | { kind: "template"; view: TemplateView } | { kind: "scratch" }

/** Milliseconds between two fields a draft fills (none under reduced motion). */
const FILL_GAP = 60
const reducedMotion = () => document.documentElement.dataset.motion === "off" || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches)

const HEAD = {
  ai: { title: "newAgent.flow.ai", hint: "newAgent.flow.aiHint" },
  list: { title: "newAgent.flow.list", hint: "newAgent.flow.listHint" },
  edit: { title: "newAgent.flow.updated", hint: "newAgent.flow.editHint" },
  browse: { title: "newAgent.title", hint: "newAgent.hint" },
  template: { title: "newAgent.review.title", hint: "newAgent.review.hint" },
  scratch: { title: "newAgent.scratch.title", hint: "newAgent.scratch.hint" }
} as const

export function NewAgentDialog({ place, onClose, isOpen = true, request: task }: { place: Place | null; onClose: () => void; /** False while the modal plays its exit; the host unmounts nothing until then. */ isOpen?: boolean; /** The task written before opening: drafted from, and returned to once the agents exist. */ request?: AgentRequest }) {
  const navigate = useNavigate()
  const models = useResource(() => engine.agents.models())
  const servers = useResource(() => engine.agents.connectors())
  const importer = useAgentImport(place?.kind === "project" ? place.id : null)
  const fallbackModel = models.state.kind === "ready" ? (builderModel(models.state.data) ?? "") : ""
  const noModel = models.state.kind === "ready" && fallbackModel === ""

  const { agents } = useShell()
  const [items, setItems] = useState<Candidate[]>([])
  const [goal, setGoal] = useState(task?.text ?? "")
  const goalRef = useRef<HTMLTextAreaElement>(null)
  const [teamName, setTeamName] = useState<string | null>(null)
  const serial = useRef(0)
  const [baseHue] = useState(agents.length)
  const scratchColor = HUES[(baseHue + items.length) % HUES.length]!
  const proposals = (list: readonly DraftedAgent[]): Candidate[] => list.map((agent, index) => ({
    id: ++serial.current, fields: fieldsOfDraft(agent), color: HUES[(baseHue + items.length + index) % HUES.length]!,
    selected: false, addToPlace: !!place, reason: agent.reason
  }))
  const suggest = useDraft((list) => {
    const next = proposals(list)
    suggest.reset()
    setGoal("")
    setItems((prev) => [...prev, ...next])
    setStep({ kind: "list" })
  })
  const generate = () => {
    if (!goal.trim() || !fallbackModel || suggest.phase === "drafting") return
    suggest.run({ request: goal.trim(), model: fallbackModel, projectId: place?.kind === "project" ? place.id : null, locked: undefined })
  }
  const [step, setStep] = useState<Step>({ kind: task?.start ?? (task?.text ? "ai" : "browse") })
  // A reply that arrives after the modal closed is dropped.
  useEffect(() => {
    if (!isOpen) suggest.stop()
  }, [isOpen])
  const modelName = models.state.kind === "ready" ? (models.state.data.find((m) => m.id === fallbackModel)?.name || fallbackModel) : ""
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState<TemplateCategory | "all">("all")
  const [form, setForm] = useState<{ fields: Fields; sources: Sources }>({ fields: blankFields(""), sources: emptySources() })
  const [assisting, setAssisting] = useState(false)
  const [request, setRequest] = useState("")
  const [filled, setFilled] = useState<ReadonlySet<FieldKey>>(new Set())
  // The fields are still easing in one after the other: the form stays quiet and Create stays off until the last one lands.
  const [filling, setFilling] = useState(false)
  const [addToPlace, setAddToPlace] = useState(place !== null)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const clearTimers = () => {
    timers.current.forEach(clearTimeout)
    timers.current = []
  }
  useEffect(() => clearTimers, [])

  // The model a blank form starts on, once the models are read (unless the person picked one).
  useEffect(() => {
    if (fallbackModel !== "" && form.fields.model === "") setForm((f) => ({ ...f, fields: { ...f.fields, model: fallbackModel } }))
  }, [fallbackModel])

  // A reply fills the fields one after the other; a field the person made theirs meanwhile is skipped (applyOne).
  const draft = useDraft((list) => {
    if (list.length > 1) {
      const next = proposals(list)
      next[0]!.fields = mergeDraft(form.fields, form.sources, next[0]!.fields).fields
      next[0]!.addToPlace = addToPlace
      saved.current.delete("scratch")
      draft.reset()
      setAssisting(false)
      setRequest("")
      setItems((prev) => [...prev, ...next])
      setStep({ kind: "list" })
      return
    }
    const reply = fieldsOfDraft(list[0]!)
    const keys = changedKeys(form.fields, form.sources, reply)
    const gap = reducedMotion() ? 0 : FILL_GAP
    clearTimers()
    setFilled(new Set())
    setFilling(keys.length > 0)
    keys.forEach((key, i) => {
      timers.current.push(setTimeout(() => {
        setForm((state) => applyOne(state, key, reply))
        setFilled((now) => new Set(now).add(key))
        if (i === keys.length - 1) setFilling(false)
      }, i * gap))
    })
  })
  const drafting = draft.phase === "drafting" || filling

  const edit = <K extends FieldKey>(key: K, value: Fields[K]) => setForm((s) => ({ fields: { ...s.fields, [key]: value }, sources: { ...s.sources, [key]: "mine" } }))
  const fill = () => {
    const text = request.trim()
    if (text === "" || drafting || !form.fields.model) return
    setFilled(new Set())
    draft.run({ request: text, model: form.fields.model || fallbackModel, projectId: place?.kind === "project" ? place.id : null, locked: lockedOf(form.fields, form.sources) })
  }
  const stop = () => (clearTimers(), setFilling(false), draft.stop())

  // Each starting point owns its edits until this dialog closes.
  const saved = useRef(new Map<string, { form: typeof form; addToPlace: boolean }>())
  const restore = (id: string, initial: Fields) => {
    const previous = saved.current.get(id)?.form
    setAddToPlace(saved.current.get(id)?.addToPlace ?? place !== null)
    setForm(previous ? { ...previous, fields: { ...previous.fields, model: previous.fields.model || fallbackModel } } : { fields: initial, sources: emptySources() })
    setFilled(new Set())
    setError(null)
  }
  const openTemplate = (view: TemplateView) => {
    restore(view.tpl.id, fieldsOfTemplate(view.tpl, fallbackModel, (key) => t(key as "newAgent.title")))
    setStep({ kind: "template", view })
  }
  const openScratch = (text: string) => {
    restore("scratch", blankFields(fallbackModel))
    if (!saved.current.has("scratch") || !request.trim()) {
      setRequest(text)
      setAssisting(text !== "")
    }
    setStep({ kind: "scratch" })
  }
  const goBrowse = () => {
    setError(null)
    setStep({ kind: "browse" })
  }
  const back = () => {
    if (creating || step.kind === "browse") return
    if (step.kind === "edit") { setError(null); setStep({ kind: "list" }); return }
    if (step.kind === "ai") suggest.stop()
    if (step.kind === "scratch" || step.kind === "template") {
      saved.current.set(step.kind === "scratch" ? "scratch" : step.view.tpl.id, { form, addToPlace })
      stop()
    }
    goBrowse()
  }
  const tpl = step.kind === "template" ? step.view.tpl : step.kind === "edit" ? step.item.view?.tpl : undefined
  const color = step.kind === "template" ? step.view.color : step.kind === "edit" ? step.item.color : scratchColor
  const ready = canCreate(form.fields, drafting) && !!form.fields.model && !creating
  const editing = step.kind === "template" || step.kind === "scratch" || step.kind === "edit"
  const current = (): Candidate => ({
    id: ++serial.current, fields: form.fields, color, selected: true, addToPlace,
    ...(step.kind === "template" ? { view: step.view } : {})
  })
  const collect = (another: boolean) => {
    if (!ready) return
    if (step.kind === "edit") {
      setItems(items.map((row) => row.id === step.item.id ? { ...row, fields: form.fields, addToPlace } : row))
    } else {
      setItems([...items, current()])
      saved.current.delete(tpl?.id ?? "scratch")
      if (!tpl) { draft.reset(); setRequest(""); setAssisting(false) }
    }
    setError(null)
    setStep({ kind: another ? "browse" : "list" })
  }
  const editItem = (item: Candidate) => {
    setForm({ fields: item.fields, sources: emptySources() })
    setFilled(new Set())
    setAddToPlace(item.addToPlace)
    setError(null)
    setStep({ kind: "edit", item })
  }

  // Sequential writes keep project/channel membership updates ordered. A retry skips successful rows.
  const submit = async (rows: Candidate[], batch: boolean) => {
    const selected = rows.filter((row) => row.selected)
    if (creating || !selected.length) return
    if (selected.every((row) => row.createdId) && (teamName === null || selected.length < 2)) {
      if (task) task.onDone(selected.map((row) => row.createdId!))
      else navigate("/agents")
      return
    }
    const asTeam = batch && teamName !== null && selected.length > 1
    if (asTeam && (!teamName.trim() || selected.length > TEAM_MAX)) return
    setCreating(true)
    setError(null)
    const results = [...rows]
    let active: Candidate | undefined
    try {
      for (const row of selected) {
        if (row.createdId) continue
        active = row
        const template = row.view?.tpl
        const body = createPayload(row.fields, template ? { knowledge: template.knowledge, memory: template.memory } : {})
        const made = await engine.agents.create({ ...body, color: row.color })
        let notPlaced = false
        if (place && row.addToPlace) {
          try {
            notPlaced = !(await (place.kind === "project" ? placeInProject(place.id, made.id) : placeInChat(place.id, made.id)))
          } catch { notPlaced = true }
        }
        results[rows.indexOf(row)] = { ...row, createdId: made.id, notPlaced }
        if (batch) setItems([...results])
      }
      active = undefined
      const created = results.filter((row) => row.selected && row.createdId)
      if (asTeam) {
        await engine.agents.createTeam({ name: teamName.trim(), projectId: place?.kind === "project" ? place.id : null, agentIds: created.map((row) => row.createdId!) })
      }
      if (created.some((row) => row.notPlaced)) {
        setItems(created)
        setTeamName(null)
        setStep({ kind: "list" })
        setCreating(false)
        return
      }
      if (task) task.onDone(created.map((row) => row.createdId!))
      else navigate(asTeam ? "/agents?tab=teams" : created.length === 1 ? `/agents/${created[0]!.createdId}` : "/agents")
    } catch (e) {
      setError(active && batch ? t("newAgent.flow.retry", { name: active.fields.name }) : refusal(e, t(active ? "newAgent.error.create" : "teams.saveFailed")))
      setCreating(false)
    }
  }
  const confirm = () => {
    if (!editing || !ready) return
    if (items.length || step.kind === "edit") collect(false)
    else void submit([current()], false)
  }
  useShortcut("createAgent", confirm, { enabled: editing })

  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.key !== "Escape" || step.kind === "browse") return
    e.preventDefault()
    e.stopPropagation()
    back()
  }

  const available = servers.state.kind === "ready" ? connectorsFor(servers.state.data, place?.kind === "project" && addToPlace ? place.id : null) : []
  const connectors: Connector[] = available.map(connectorOf)
  for (const id of tpl?.connectors ?? []) {
    const entry = CATALOG.find((c) => c.id === id)
    if (!entry || !connectedOf(available, entry)) connectors.push({ id, name: entry?.name ?? id, connected: false })
  }
  const head = HEAD[step.kind]
  const name = form.fields.name.trim()

  const missingModel = !form.fields.model && (noModel || models.state.kind === "failed")
  const needs = !form.fields.model
    ? t(models.state.kind === "loading" ? "common.loading" : models.state.kind === "failed" ? "common.loadFailed" : "builder.noModelTitle")
    : !name ? t("newAgent.needName") : t("newAgent.needDescription")

  return (
    <Dialog
      title={t(head.title)}
      isOpen={isOpen}
      onClose={() => { if (!creating) onClose() }}
      width={920}
      className={step.kind === "ai" ? `${MODAL} [--na-height:34rem]` : MODAL}
      header={(title) => (
        <div className="flex shrink-0 flex-wrap items-center gap-3 px-6 py-4 max-[600px]:px-4">
          {editing && <AgentFace name={name || "?"} color={color} size={40} />}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {title}
            {step.kind !== "browse" && <p className="m-0 text-small text-fg-secondary max-[480px]:hidden">{t(head.hint)}</p>}
          </div>
          {step.kind === "browse" && (
            <div className="flex gap-2 max-[600px]:order-last max-[600px]:w-full max-[600px]:[&_.zr-button]:flex-1">
              <Button variant="secondary" onPress={() => openScratch("")} data-testid="scratch"><Plus size={16} aria-hidden className="max-[400px]:hidden" />{t("newAgent.scratch.title")}</Button>
              <Button variant="primary" onPress={() => { if (!goal) setGoal(query.trim()); setStep({ kind: "ai" }) }}><Bolt size={16} aria-hidden className="max-[400px]:hidden" />{t("newAgent.flow.ai")}</Button>
            </div>
          )}
          <IconButton isDisabled={creating} icon={Close} label={t("common.close")} onPress={onClose} />
        </div>
      )}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: only listens to the key events bubbling up from the controls inside (dialog shortcuts); it is not a control itself. */}
      <div key={step.kind} className="flex min-h-0 flex-1 animate-float-in flex-col motion-reduce:animate-none" onKeyDown={onKey}>
        {step.kind === "browse" ? (
          <>
            <Browse query={query} onQuery={setQuery} category={category} onCategory={setCategory} onScratch={openScratch} onTemplate={openTemplate} onImport={importer.open} />
            {!!items.length && <Foot><Foot.Spacer /><Button variant="primary" onPress={() => setStep({ kind: "list" })}>{t("newAgent.flow.listCount", { n: items.length })}</Button></Foot>}
          </>
        ) : step.kind === "ai" ? (
          <>
            <Body form>
              <div className="flex w-full max-w-(--page-w) flex-col gap-4">
                <label className="zr-field">
                  <span className="text-title font-semibold">{t("newAgent.flow.goal")}</span>
                  <textarea ref={goalRef} maxLength={4000} autoFocus rows={6} className="zr-input zr-textarea" placeholder={t("newAgent.flow.example")} value={goal} readOnly={suggest.phase === "drafting"} onChange={(e) => setGoal(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); generate() } }} />
                </label>
                <p className="m-0 text-small text-fg-muted">{t("newAgent.flow.guidance")}</p>
                {fallbackModel && <p className="m-0 text-small text-fg-muted">{t("newAgent.flow.model", { model: modelName })}</p>}
                {task?.hasFiles && <p className="m-0 text-small text-fg-muted">{t("newAgent.flow.files")}</p>}
                {!goal.trim() && (
                  <div className="grid grid-cols-2 gap-3 max-[540px]:grid-cols-1">
                    {(["solo", "team"] as const).map((kind) => {
                      const example = t(kind === "solo" ? "newAgent.flow.soloExample" : "newAgent.flow.teamExample")
                      return (
                        <button type="button" key={kind} className="flex flex-col gap-1 rounded-item border border-border bg-field p-3 text-left hover:border-border-strong focus-visible:border-border-focus" onClick={() => { setGoal(example); goalRef.current?.focus() }}>
                          <strong className="text-body font-medium">{t(kind === "solo" ? "newAgent.flow.solo" : "newAgent.flow.group")}</strong>
                          <span className="text-small text-fg-secondary">{example}</span>
                        </button>
                      )
                    })}
                  </div>
                )}
                {suggest.phase === "drafting" && <p role="status">{t("newAgent.flow.generating")}</p>}
                {suggest.phase === "error" && <Note tone="danger">{suggest.errorMessage || t("newAgent.flow.failed")}</Note>}
                {!fallbackModel && <Note>{needs}</Note>}
              </div>
            </Body>
            <Foot>
              <Button onPress={back}><ChevronLeft size={16} aria-hidden />{t("nav.back")}</Button>
              <Foot.Spacer />
              {suggest.phase === "error" && <Button variant="secondary" onPress={() => openScratch(goal.trim())}>{t("newAgent.scratch.title")}</Button>}
              {noModel ? <Button onPress={() => navigate("/settings/providers")}>{t("builder.openProviders")}</Button>
                : models.state.kind === "failed" ? <Button onPress={models.reload}>{t("common.retry")}</Button>
                : suggest.phase === "drafting" ? <Button onPress={suggest.stop}>{t("newAgent.stop")}</Button>
                : <Button variant="primary" isDisabled={!goal.trim() || !fallbackModel} onPress={generate}>{suggest.phase === "error" ? t("common.retry") : t("newAgent.flow.generate")}</Button>}
            </Foot>
          </>
        ) : step.kind === "list" ? (
          <ReviewList items={items} place={place?.name} project={place?.kind === "project" ? place.name : undefined} busy={creating} error={error} connectorNames={Object.fromEntries(connectors.map((connector) => [connector.id, connector.name]))}
            teamName={teamName} onTeamName={setTeamName} onAdd={goBrowse} onEdit={editItem} onSubmit={() => void submit(items, true)}
            onChange={(next) => { setItems(next); setError(null); if (!next.length) { setTeamName(null); goBrowse() } }} />
        ) : (
          <>
            <Body form>
              <div className="w-full">
                <AgentForm
                  fields={form.fields}
                  busy={drafting}
                  assisting={step.kind === "scratch" && assisting}
                  {...(step.kind === "scratch" ? { sources: form.sources } : {})}
                  onEdit={edit}
                  pending={(key) => drafting && form.sources[key] !== "mine"}
                  filled={(key) => filled.has(key)}
                  connectors={connectors}
                  onGrant={(id, grant) => setForm((prev) => ({ ...prev, fields: { ...prev.fields, grants: { ...prev.fields.grants, [id]: grant } } }))}
                  onConnect={() => navigate("/settings/connectors")}
                  where={<PlaceField place={place} addToPlace={addToPlace} onAddToPlace={setAddToPlace} />}
                >
                  {step.kind === "scratch" ? (
                    <>
                      {!noModel && models.state.kind !== "failed" && (
                        <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
                          <strong className="text-body font-semibold">{t("newAgent.identity")}</strong>
                          <Button variant="secondary" size="sm" aria-expanded={assisting} isDisabled={drafting} onPress={() => setAssisting(!assisting)}>{t("newAgent.assist")}</Button>
                        </div>
                      )}
                      {assisting && !noModel && (
                        <Panel strong data-busy={drafting || undefined} className="flex flex-col gap-2.5 px-4 py-3.5 focus-within:border-border-field-focus">
                          <textarea
                            id="na-prompt"
                            className="w-full resize-none text-body-sm border-0 bg-transparent leading-body text-fg outline-none font-[family-name:inherit] placeholder:text-fg-dim"
                            aria-label={t("newAgent.prompt.label")}
                            placeholder={t("newAgent.prompt.placeholder")}
                            rows={2}
                            value={request}
                            autoFocus
                            onChange={(e) => setRequest(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.nativeEvent.isComposing) (e.preventDefault(), fill())
                            }}
                          />
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-small text-fg-dim" role="status">{drafting ? t("newAgent.drafting") : draft.drafted ? t("newAgent.prompt.keep") : t("newAgent.prompt.keys")}</span>
                            {drafting ? (
                              <Button size="sm" variant="secondary" onPress={stop}>{t("newAgent.stop")}</Button>
                            ) : (
                              <Button size="sm" variant={draft.drafted || ready ? "secondary" : "primary"} isDisabled={!request.trim() || creating || !form.fields.model} onPress={fill}>{draft.drafted ? t("newAgent.redo") : t("newAgent.fill")}</Button>
                            )}
                          </div>
                        </Panel>
                      )}
                      {assisting && draft.phase === "error" && (
                        <div className="flex items-center gap-3">
                          <div className="flex-1"><Note tone="danger">{draft.errorMessage || t("newAgent.error.draft")}</Note></div>
                          <Button size="sm" variant="secondary" onPress={fill}>{t("common.retry")}</Button>
                        </div>
                      )}
                    </>
                  ) : null}
                </AgentForm>
              </div>
            </Body>
            <Foot>
              {error && <div role="alert" className="w-full [overflow-wrap:anywhere]"><Note tone="danger">{error}</Note></div>}
              <Button isDisabled={creating} onPress={back}><ChevronLeft size={16} aria-hidden />{t("nav.back")}</Button>
              <Foot.Spacer />
              {!ready && !creating && !drafting && <span id="na-needs" role="status" className="min-w-0 text-small text-fg-secondary max-[720px]:order-first max-[720px]:w-full">{needs}</span>}
              {ready && !items.length && step.kind !== "edit" && <Button className="max-[520px]:order-first max-[520px]:w-full" variant="secondary" onPress={() => collect(true)}>{t("newAgent.flow.add")}</Button>}
              {missingModel ? (
                <Button variant="primary" onPress={noModel ? () => navigate("/settings/providers") : models.reload}>
                  {t(noModel ? "builder.openProviders" : "common.retry")}
                </Button>
              ) : (
                <Button variant="primary" className="min-w-0 max-w-[60%]" isDisabled={!ready} aria-describedby={ready || creating || drafting ? undefined : "na-needs"} onPress={confirm}>
                  <span className="truncate">{creating ? t("newAgent.creating") : step.kind === "edit" ? t("newAgent.flow.save") : items.length ? t("newAgent.flow.addList") : name ? t("newAgent.createNamed", { name }) : t("newAgent.create")}</span>
                </Button>
              )}
            </Foot>
          </>
        )}
      </div>
      {importer.element}
    </Dialog>
  )
}
