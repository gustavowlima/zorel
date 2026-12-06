// Step 2 of the New agent modal: one form for a template and for Do zero. Name, role, what it does, the full instructions
// (folded), model and reasoning, access (never full here), what it will use, and where it works (spec 041). Each field may
// say where its value came from: "From the draft" or "Yours" (Do zero only).
import { t } from "@zorel/i18n"
import { AgentFace, Button, Collapse, Select, StepSlider, Switch } from "@zorel/ui"
import { ChevronDown } from "lucide-react"
import { type ReactNode, useState } from "react"
import { ModelPicker } from "../../chat/model-picker"
import { EFFORTS, takesEffort } from "../../chat/model-picker/rules"
import type { Effort } from "../types.ts"
import type { FieldKey, Fields, Sources } from "./rules.ts"

export interface Connector {
  id: string
  name: string
  connected: boolean
}

const SOURCE_LABEL = { draft: "newAgent.source.draft", mine: "newAgent.source.mine" } as const

export interface AgentFormProps {
  fields: Fields
  /** Field sources (Do zero); absent for a template. */
  sources?: Sources
  onEdit: <K extends FieldKey>(key: K, value: Fields[K]) => void
  /** The fields a running draft may still fill (shown quiet). */
  pending: (key: FieldKey) => boolean
  /** The fields the latest draft filled (they ease in). */
  filled: (key: FieldKey) => boolean
  subtitle: string
  connectors: readonly Connector[]
  onConnect: () => void
  place: { name: string } | null
  addToPlace: boolean
  onAddToPlace: (on: boolean) => void
}

export function AgentForm(props: AgentFormProps) {
  const { fields, sources, onEdit, pending, filled } = props
  const [open, setOpen] = useState(false)
  /** One field's frame: the source label on the right of its label, the quiet and ease-in states. */
  const slot = (key: FieldKey, body: ReactNode, wide = true) => {
    const source = sources?.[key]
    return (
      <div className={wide ? "na-field" : "na-field na-field-half"} data-pending={pending(key) || undefined} data-filled={filled(key) || undefined}>
        {source && source !== "empty" && <span className={`na-source na-source-${source}`}>{t(SOURCE_LABEL[source])}</span>}
        {body}
      </div>
    )
  }
  const text = (key: "name" | "title" | "description", label: string, multiline = false) =>
    slot(
      key,
      <label className="zr-field">
        <span className="zr-field-label">{label}</span>
        {multiline ? (
          <textarea className="zr-input zr-textarea" rows={2} value={fields[key]} onChange={(e) => onEdit(key, e.target.value)} />
        ) : (
          <input className="zr-input" value={fields[key]} onChange={(e) => onEdit(key, e.target.value)} data-testid={`field-${key}`} />
        )}
      </label>
    )
  const lines = fields.instructions === "" ? 0 : fields.instructions.split("\n").length
  const choice = { model: fields.model, accountId: null, effort: fields.effort, pinned: true }
  const name = fields.name.trim()
  return (
    <div className="na-form">
      <div className="na-who">
        <AgentFace name={name || "?"} size={44} />
        <div>
          <strong className="na-who-name">{name || t("newAgent.create")}</strong>
          <p className="na-who-sub">{props.subtitle}</p>
        </div>
      </div>
      {text("name", t("newAgent.form.name"))}
      {text("title", t("newAgent.form.title"))}
      {text("description", t("newAgent.form.description"), true)}
      {slot(
        "instructions",
        <div className="na-fold">
          <button type="button" className="na-fold-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <span>{t("newAgent.form.instructions")}</span>
            <span className="na-fold-count">{t("newAgent.form.lines", { count: lines })}<ChevronDown size={14} aria-hidden className="na-fold-chevron" /></span>
          </button>
          <Collapse open={open}>
            <textarea className="zr-input zr-textarea na-instructions" aria-label={t("newAgent.form.instructions")} rows={9} value={fields.instructions} onChange={(e) => onEdit("instructions", e.target.value)} />
          </Collapse>
        </div>
      )}
      <div className="na-row">
        {slot(
          "model",
          <div className="zr-field">
            <span className="zr-field-label">{t("newAgent.form.model")}</span>
            <ModelPicker
              value={choice}
              above={false}
              onChange={(c) => {
                if (c.model !== fields.model) onEdit("model", c.model)
                if (c.effort !== fields.effort) onEdit("effort", c.effort)
              }}
            />
          </div>,
          false
        )}
        {takesEffort(choice) &&
          slot(
            "effort",
            <div className="zr-field">
              <span className="zr-field-label">{t("newAgent.form.effort")}</span>
              <StepSlider
                label={t("newAgent.form.effort")}
                options={EFFORTS.map((e) => ({ id: e, label: t(`model.effortLevel.${e}`) }))}
                value={fields.effort ?? "default"}
                onChange={(e) => onEdit("effort", e === "default" ? null : (e as Effort))}
              />
            </div>,
            false
          )}
      </div>
      {slot(
        "access",
        <div className="zr-field">
          <span className="zr-field-label">{t("newAgent.form.access")}</span>
          <Select
            label={t("newAgent.form.access")}
            value={fields.access}
            onChange={(id) => onEdit("access", id === "ask" ? "ask" : "workspace")}
            options={[{ id: "workspace", label: t("newAgent.form.accessWorkspace") }, { id: "ask", label: t("newAgent.form.accessAsk") }]}
          />
        </div>
      )}
      <div className="na-field">
        <span className="zr-field-label">{t("newAgent.form.uses")}</span>
        <div className="na-uses">
          <div className="na-use" data-filled={filled("web") || undefined}>
            <Switch isSelected={fields.web} onChange={(on) => onEdit("web", on)}>{t("newAgent.form.web")}</Switch>
          </div>
          <div className="na-use" data-filled={filled("browser") || undefined}>
            <Switch isSelected={fields.browser} onChange={(on) => onEdit("browser", on)}>{t("newAgent.form.browser")}</Switch>
          </div>
          {props.connectors.map((c) => (
            <div key={c.id} className="na-use">
              <span className="na-use-name">{c.name}</span>
              {c.connected ? (
                <span className="na-use-state">{t("newAgent.form.connected")}</span>
              ) : (
                <span className="na-use-end">
                  <span className="na-use-state">{t("newAgent.form.connectorHint")}</span>
                  <Button size="sm" variant="secondary" onPress={props.onConnect}>{t("newAgent.form.connect")}</Button>
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="na-field">
        <span className="zr-field-label">{t("newAgent.where.title")}</span>
        {props.place ? (
          <div className="na-use">
            <Switch isSelected={props.addToPlace} onChange={props.onAddToPlace}>{t("newAgent.where.add", { place: props.place.name })}</Switch>
          </div>
        ) : null}
        {(!props.place || !props.addToPlace) && <p className="zr-field-hint">{t("newAgent.where.nowhere")}</p>}
      </div>
    </div>
  )
}
