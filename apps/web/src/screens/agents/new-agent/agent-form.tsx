// Step 2 of the New agent modal: one form for a template and for Do zero. Name, role, what it does, the full instructions
// (folded), model and reasoning, access (never full here), what it will use, and where it works (spec 041). Each field may
// say where its value came from: "From the draft" or "Yours" (Do zero only).
import { t } from "@zorel/i18n"
import { AgentFace, Button, Collapse, cx, Select, StepSlider, Switch } from "@zorel/ui"
import { ChevronDown } from "@zorel/icons"
import { type ReactNode, useId, useState } from "react"
import { ModelPicker } from "../../chat/model-picker"
import { EFFORTS, takesEffort } from "../../chat/model-picker/rules"
import type { Effort } from "../types.ts"
import { Dim, FormField, Panel, UseRow } from "./parts.tsx"
import type { FieldKey, Fields, Sources } from "./rules.ts"

export interface Connector {
  id: string
  name: string
  connected: boolean
}

const SOURCE_LABEL = { draft: "newAgent.source.draft", mine: "newAgent.source.mine" } as const

/** Full-width controls inside a field (the select and model triggers are other components' classes). */
const WIDE = "[&_.zr-select]:w-full [&_.zr-select-trigger]:w-full [&_.zr-model]:w-full [&_.zr-model-trigger]:w-full"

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
  /** Do zero: model, access and uses fold under "Advanced" (a template shows them all). */
  folded?: boolean
  /** A draft is running or its fields are still landing. */
  busy?: boolean
  addToPlace: boolean
  onAddToPlace: (on: boolean) => void
}

export function AgentForm(props: AgentFormProps) {
  const { fields, sources, onEdit, pending, filled } = props
  const [open, setOpen] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const usesId = useId()
  /** One field's frame: the source label on the right of its label, the quiet and ease-in states. */
  const slot = (key: FieldKey, body: ReactNode, wide = true) => {
    const source = sources?.[key]
    return (
      <FormField half={!wide} className={WIDE} data-pending={pending(key) || undefined} data-filled={filled(key) || undefined} {...(source && source !== "empty" ? { source: { text: t(SOURCE_LABEL[source]), mine: source === "mine" } } : {})}>
        {body}
      </FormField>
    )
  }
  const text = (key: "name" | "title" | "description", label: string, multiline = false) =>
    slot(
      key,
      // biome-ignore lint/a11y/noLabelWithoutControl: the label wraps an input or a textarea picked by the conditional below, which the rule cannot follow.
      <label className="zr-field">
        <span className="zr-field-label">{label}</span>
        {multiline ? (
          <textarea className="zr-input zr-textarea resize-none!" rows={2} value={fields[key]} onChange={(e) => onEdit(key, e.target.value)} />
        ) : (
          <input className="zr-input" value={fields[key]} onChange={(e) => onEdit(key, e.target.value)} data-testid={`field-${key}`} />
        )}
      </label>
    )
  const lines = fields.instructions === "" ? 0 : fields.instructions.split("\n").length
  const choice = { model: fields.model, accountId: null, effort: fields.effort, pinned: true }
  const name = fields.name.trim()
  const advanced = (
    <>
      <div className="flex items-start gap-4 max-[720px]:flex-col">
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
      <FormField>
        <span id={usesId} className="zr-field-label">{t("newAgent.form.uses")}</span>
        <Panel role="group" aria-labelledby={usesId} className="flex flex-col">
          <UseRow data-filled={filled("web") || undefined}>
            <Switch isSelected={fields.web} onChange={(on) => onEdit("web", on)}>{t("newAgent.form.web")}</Switch>
          </UseRow>
          <UseRow data-filled={filled("browser") || undefined}>
            <Switch isSelected={fields.browser} onChange={(on) => onEdit("browser", on)}>{t("newAgent.form.browser")}</Switch>
          </UseRow>
          {props.connectors.map((c) => (
            <UseRow key={c.id}>
              <span className="font-medium">{c.name}</span>
              {c.connected ? (
                <Dim>{t("newAgent.form.connected")}</Dim>
              ) : (
                <span className="inline-flex items-center gap-3">
                  <Dim>{t("newAgent.form.connectorHint")}</Dim>
                  <Button size="sm" variant="secondary" onPress={props.onConnect}>{t("newAgent.form.connect")}</Button>
                </span>
              )}
            </UseRow>
          ))}
        </Panel>
      </FormField>
    </>
  )
  return (
    <div className="flex flex-col gap-4" aria-busy={props.busy || undefined}>
      <div className="flex items-center gap-3">
        <AgentFace name={name || "?"} size={44} {...(name ? {} : { color: "var(--color-text-dim)" })} />
        <div>
          <strong className={cx("text-title leading-title", !name && "text-fg-dim")}>{name || t("newAgent.untitled")}</strong>
          <p className="mt-0.5 mb-0 text-body-sm text-fg-secondary">{props.subtitle}</p>
        </div>
      </div>
      {text("name", t("newAgent.form.name"))}
      {text("title", t("newAgent.form.title"))}
      {text("description", t("newAgent.form.description"), true)}
      {slot(
        "instructions",
        <Panel>
          <button type="button" className="flex w-full cursor-pointer items-center justify-between border-0 bg-transparent px-4 py-3 font-[family-name:inherit] text-fg" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <span>{t("newAgent.form.instructions")}</span>
            <span className="inline-flex items-center gap-1.5 text-small text-fg-dim">{t("newAgent.form.lines", { count: lines })}<ChevronDown size={16} aria-hidden data-open={open || undefined} className="data-[open]:rotate-180 transition-transform duration-(--dur-fast) ease-out motion-reduce:transition-none" /></span>
          </button>
          <Collapse open={open}>
            <textarea className="zr-input zr-textarea mx-3 mb-3 w-[calc(100%-var(--spacing)*6)] resize-none! font-[family-name:inherit]" aria-label={t("newAgent.form.instructions")} rows={9} value={fields.instructions} onChange={(e) => onEdit("instructions", e.target.value)} />
          </Collapse>
        </Panel>
      )}
      {props.folded ? (
        <Panel>
          <button type="button" className="flex w-full cursor-pointer items-center justify-between border-0 bg-transparent px-4 py-3 font-[family-name:inherit] text-fg" aria-expanded={advancedOpen} onClick={() => setAdvancedOpen((v) => !v)}>
            <span>{t("newAgent.form.advanced")}</span>
            <span className="inline-flex items-center gap-1.5 text-small text-fg-dim">{fields.model} · {t(fields.access === "ask" ? "newAgent.form.accessAsk" : "newAgent.form.accessWorkspace")}<ChevronDown size={16} aria-hidden data-open={advancedOpen || undefined} className="data-[open]:rotate-180 transition-transform duration-(--dur-fast)" /></span>
          </button>
          <Collapse open={advancedOpen}>
            <div className={cx("flex flex-col gap-4 px-4 pb-4", WIDE)}>{advanced}</div>
          </Collapse>
        </Panel>
      ) : advanced}
      <FormField>
        <span className="zr-field-label">{t("newAgent.where.title")}</span>
        {props.place ? (
          <UseRow alone>
            <Switch isSelected={props.addToPlace} onChange={props.onAddToPlace}>{t("newAgent.where.add", { place: props.place.name })}</Switch>
          </UseRow>
        ) : null}
        {(!props.place || !props.addToPlace) && <p className="zr-field-hint m-0">{t("newAgent.where.nowhere")}</p>}
      </FormField>
    </div>
  )
}
