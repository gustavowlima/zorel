// The New agent modal (spec 042): one dialog, two steps. Browse (templates, "Do zero" first) → the one form (AgentForm),
// prefilled by a template or by a draft of the person's words (Do zero). Create posts the agent, adds it to the place the
// modal was opened from when that switch is on (spec 041), then opens it. Esc closes on browse and goes Back on the
// form (Back keeps what was typed until the dialog closes); Mod+Enter creates.
import type { DraftedAgent, TemplateCategory } from "@zorel/client"
import { t } from "@zorel/i18n"
import { Button, Dialog, IconButton, Note } from "@zorel/ui"
import { ChevronLeft, Download, Close } from "@zorel/icons"
import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../../engine"
import { useShortcut } from "../../../shell/shortcuts"
import { useResource } from "../../../state/resource"
import { connectedOf, CATALOG } from "../../settings/sections-b/rules/connectors"
import { placeInChat, placeInProject } from "../data.ts"
import { builderModel } from "../rules.ts"
import { useAgentImport } from "../transfer.tsx"
import { refusal } from "../ui.tsx"
import { Body, Foot, Panel } from "./parts.tsx"
import { AgentForm, type Connector } from "./agent-form.tsx"
import { Browse } from "./browse.tsx"
import { applyOne, blankFields, canCreate, changedKeys, createPayload, emptySources, fieldsOfDraft, fieldsOfTemplate, lockedOf, type FieldKey, type Fields, type Sources, type TemplateView } from "./rules.ts"
import { useDraft } from "./use-draft.ts"
import "./new-agent.css"

export interface Place {
  kind: "chat" | "project"
  id: string
  /** "# general" or the project's name. */
  name: string
}

/** The modal: 48px from the window's edges, a fixed height; the dialog inside drops its padding (the header, body and footer pad themselves). */
const MODAL = "w-[calc(100%-var(--spacing)*12)]! [&_[role=dialog]]:h-[min(calc(var(--spacing)*170),calc(100vh-var(--spacing)*12))] [&_[role=dialog]]:gap-0! [&_[role=dialog]]:p-0!"

type Step = { kind: "browse" } | { kind: "template"; view: TemplateView } | { kind: "scratch" }

/** Milliseconds between two fields a draft fills (none under reduced motion). */
const FILL_GAP = 60
const reducedMotion = () => document.documentElement.dataset.motion === "off" || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches)

const HEAD = {
  browse: { title: "newAgent.title", hint: "newAgent.hint" },
  template: { title: "newAgent.review.title", hint: "newAgent.review.hint" },
  scratch: { title: "newAgent.scratch.title", hint: "newAgent.scratch.hint" }
} as const

export function NewAgentDialog({ place, onClose }: { place: Place | null; onClose: () => void }) {
  const navigate = useNavigate()
  const models = useResource(() => engine.agents.models())
  const servers = useResource(() => engine.agents.connectors())
  const importer = useAgentImport(place?.kind === "project" ? place.id : null)
  const fallbackModel = models.state.kind === "ready" ? (builderModel(models.state.data) ?? "") : ""
  const noModel = models.state.kind === "ready" && fallbackModel === ""

  const [step, setStep] = useState<Step>({ kind: "browse" })
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState<TemplateCategory | "all">("all")
  const [form, setForm] = useState<{ fields: Fields; sources: Sources }>({ fields: blankFields(""), sources: emptySources() })
  const [request, setRequest] = useState("")
  const [filled, setFilled] = useState<ReadonlySet<FieldKey>>(new Set())
  const [addToPlace, setAddToPlace] = useState(place !== null)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const clearTimers = () => {
    timers.current.forEach(clearTimeout)
    timers.current = []
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: cleanup on unmount only; `clearTimers` is recreated each render but only touches the ref.
  useEffect(() => clearTimers, [])

  // The model a blank form starts on, once the models are read (unless the person picked one).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the model list arrives (`fallbackModel`); re-running on every model edit would fight the person's pick.
  useEffect(() => {
    if (fallbackModel !== "" && form.fields.model === "") setForm((f) => ({ ...f, fields: { ...f.fields, model: fallbackModel } }))
  }, [fallbackModel])

  // A reply fills the fields one after the other; a field the person made theirs meanwhile is skipped (applyOne).
  const draft = useDraft((agent: DraftedAgent) => {
    const reply = fieldsOfDraft(agent)
    const keys = changedKeys(form.fields, form.sources, reply)
    const gap = reducedMotion() ? 0 : FILL_GAP
    clearTimers()
    setFilled(new Set())
    keys.forEach((key, i) => {
      timers.current.push(setTimeout(() => {
        setForm((state) => applyOne(state, key, reply))
        setFilled((now) => new Set(now).add(key))
      }, i * gap))
    })
  })
  const drafting = draft.phase === "drafting"

  const edit = <K extends FieldKey>(key: K, value: Fields[K]) => setForm((s) => ({ fields: { ...s.fields, [key]: value }, sources: { ...s.sources, [key]: "mine" } }))
  const fill = () => {
    const text = request.trim()
    if (text === "" || drafting || noModel) return
    setFilled(new Set())
    draft.run({ request: text, model: form.fields.model || fallbackModel, projectId: place?.kind === "project" ? place.id : null, locked: lockedOf(form.fields, form.sources) })
  }
  const stop = () => (clearTimers(), draft.stop())

  const openTemplate = (view: TemplateView) => {
    setForm({ fields: fieldsOfTemplate(view.tpl, fallbackModel, (key) => t(key as "newAgent.title")), sources: emptySources() })
    setFilled(new Set())
    setError(null)
    setStep({ kind: "template", view })
  }
  const openScratch = (text: string) => {
    // Do zero starts blank each time it is opened from browse; Back keeps it until then.
    if (step.kind !== "scratch") setForm({ fields: blankFields(fallbackModel), sources: emptySources() })
    if (text !== "") setRequest(text)
    setFilled(new Set())
    setError(null)
    setStep({ kind: "scratch" })
  }
  const back = () => (stop(), setError(null), setStep({ kind: "browse" }))

  const ready = canCreate(form.fields, drafting) && form.fields.model !== "" && !creating
  const create = async () => {
    if (!ready) return
    setCreating(true)
    setError(null)
    const tpl = step.kind === "template" ? step.view.tpl : undefined
    try {
      const made = await engine.agents.create(createPayload(form.fields, tpl ? { knowledge: tpl.knowledge, memory: tpl.memory } : {}))
      if (place && addToPlace) {
        // The agent exists either way: a place that refuses it leaves it "Nowhere yet", fixed from its page.
        await (place.kind === "project" ? placeInProject(place.id, made.id) : placeInChat(place.id, made.id)).catch((e: unknown) => console.error("new agent place:", e))
      }
      navigate(`/agents/${made.id}`)
    } catch (e) {
      setCreating(false)
      setError(refusal(e, t("newAgent.error.create")))
    }
  }
  useShortcut("createAgent", () => void create(), { enabled: step.kind !== "browse" })

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || step.kind === "browse") return
    e.preventDefault()
    e.stopPropagation()
    back()
  }

  const tpl = step.kind === "template" ? step.view.tpl : undefined
  const connectors: Connector[] = (tpl?.connectors ?? []).map((id) => {
    const entry = CATALOG.find((c) => c.id === id)
    const list = servers.state.kind === "ready" ? servers.state.data : []
    return { id, name: entry?.name ?? id, connected: entry ? connectedOf(list, entry) !== undefined : false }
  })
  const head = HEAD[step.kind]
  const name = form.fields.name.trim()

  return (
    <Dialog
      title={t(head.title)}
      isOpen
      onClose={onClose}
      width={920}
      className={MODAL}
      header={(title) => (
        <div className="flex items-start gap-3 pt-5 pr-5 pb-4 pl-6">
          {step.kind !== "browse" && <IconButton icon={ChevronLeft} label={t("nav.back")} onPress={back} />}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {title}
            <p className="m-0 text-body-sm text-fg-secondary">{t(head.hint)}</p>
          </div>
          <IconButton icon={Close} label={t("common.close")} onPress={onClose} />
        </div>
      )}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: only listens to the key events bubbling up from the controls inside (dialog shortcuts); it is not a control itself. */}
      <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKey}>
        {step.kind === "browse" ? (
          <>
            <Browse query={query} onQuery={setQuery} category={category} onCategory={setCategory} onScratch={openScratch} onTemplate={openTemplate} />
            <Foot>
              <Button variant="ghost" onPress={importer.open}><Download size={16} aria-hidden />{t("newAgent.import")}</Button>
              <Foot.Spacer />
              <Button variant="ghost" onPress={onClose}>{t("common.cancel")}</Button>
            </Foot>
          </>
        ) : (
          <>
            <Body form>
              <div className="flex w-[min(calc(var(--spacing)*150),100%)] flex-col gap-4">
                {step.kind === "scratch" && (
                  <>
                    {noModel ? (
                      <Panel strong role="note" className="flex flex-col gap-2.5 px-4 py-3.5">
                        <strong className="font-semibold">{t("builder.noModelTitle")}</strong>
                        <p className="m-0 text-small text-fg-dim">{t("builder.noModel")}</p>
                        <div><Button size="sm" variant="secondary" onPress={() => navigate("/settings/providers")}>{t("builder.openProviders")}</Button></div>
                      </Panel>
                    ) : (
                      <Panel strong data-busy={drafting || undefined} className="flex flex-col gap-2.5 px-4 py-3.5 focus-within:border-accent-line">
                        <textarea
                          className="w-full resize-none border-0 bg-transparent leading-body text-fg outline-none font-[family-name:inherit] placeholder:text-fg-dim"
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
                            <Button size="sm" variant="secondary" isDisabled={request.trim() === ""} onPress={fill}>{draft.drafted ? t("newAgent.redo") : t("newAgent.fill")}</Button>
                          )}
                        </div>
                      </Panel>
                    )}
                    {draft.phase === "error" && (
                      <div className="flex items-center gap-3">
                        <div className="flex-1"><Note tone="danger">{t("newAgent.error.draft")}</Note></div>
                        <Button size="sm" variant="secondary" onPress={fill}>{t("common.retry")}</Button>
                      </div>
                    )}
                    <div className="flex items-center gap-3 text-small text-fg-dim before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border"><span>{t("newAgent.scratch.or")}</span></div>
                  </>
                )}
                <AgentForm
                  fields={form.fields}
                  {...(step.kind === "scratch" ? { sources: form.sources } : {})}
                  onEdit={edit}
                  pending={(key) => drafting && form.sources[key] !== "mine"}
                  filled={(key) => filled.has(key)}
                  subtitle={tpl ? t("newAgent.review.sub", { category: t(`templates.cat.${tpl.category}`) }) : t("newAgent.review.unsaved")}
                  connectors={connectors}
                  onConnect={() => navigate("/settings/connectors")}
                  place={place}
                  addToPlace={addToPlace}
                  onAddToPlace={setAddToPlace}
                />
                {error && <Note tone="danger">{error}</Note>}
              </div>
            </Body>
            <Foot>
              <Button variant="ghost" onPress={back}><ChevronLeft size={16} aria-hidden />{t("nav.back")}</Button>
              <Foot.Spacer />
              <Button variant="ghost" onPress={onClose}>{t("common.cancel")}</Button>
              <Button variant="primary" isDisabled={!ready} onPress={() => void create()}>
                {creating ? t("newAgent.creating") : name ? t("newAgent.createNamed", { name }) : t("newAgent.create")}
              </Button>
            </Foot>
          </>
        )}
      </div>
      {importer.element}
    </Dialog>
  )
}
