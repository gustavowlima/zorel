// The form an agent is made with: step 2 of the New agent modal (a template, Do zero) and the edit of an agent another one
// proposed in a chat. Name, role, what it does, the full instructions, model and reasoning, access, what it will use, and
// where it works (`where`, spec 041). Each field may
// say where its value came from: "From the draft" or "Yours" (Do zero only).
import { t } from "@zorel/i18n"
import { Button, Select, Switch } from "@zorel/ui"
import { type ReactNode, useId } from "react"
import { ModelPicker } from "../../chat/model-picker"
import { EFFORTS, takesEffort } from "../../chat/model-picker/rules"
import type { Access, Effort } from "../types"
import { Dim, FormField, Panel, UseRow } from "./parts"
import type { FieldKey, Fields, Sources } from "./rules"

export interface Connector {
  id: string
  name: string
  connected: boolean
  readOnly?: boolean
}

const SOURCE_LABEL = { draft: "newAgent.source.draft", mine: "newAgent.source.mine" } as const

/** The longest text the engine takes in each field. */
const MAX = { name: 80, title: 60, description: 300, instructions: 8000 } as const

/** Full-width controls inside a field (the select and model triggers are other components' classes). */
const WIDE = "[&_.zr-select]:w-full [&_.zr-select-trigger]:w-full [&_.zr-model]:w-full [&_.zr-model-trigger]:w-full [&_.zr-model-trigger]:h-(--control-h)"

export interface AgentFormProps {
  fields: Fields
  /** Field sources (Do zero); absent for a template. */
  sources?: Sources
  onEdit: <K extends FieldKey>(key: K, value: Fields[K]) => void
  /** The fields a running draft may still fill (shown quiet). */
  pending: (key: FieldKey) => boolean
  /** The fields the latest draft filled (they ease in). */
  filled: (key: FieldKey) => boolean
  children?: ReactNode
  assisting?: boolean
  connectors: readonly Connector[]
  onConnect: () => void
  onGrant: (id: string, grant: "none" | "read" | "write") => void
  /** A draft is running or its fields are still landing. */
  busy?: boolean
  /** Where it will work (`PlaceField`); absent when that is already settled. */
  where?: ReactNode
  /** The access levels to choose from; full access only where the person decides on an agent already proposed. */
  levels?: readonly Access[]
}

const LEVEL = {
  workspace: { label: "newAgent.workspaceLabel", hint: "newAgent.workspaceHint" },
  ask: { label: "newAgent.askLabel", hint: "newAgent.askHint" },
  full: { label: "access.full", hint: "access.fullHint" }
} as const

/** The place the agent joins when it is created: a switch, or a line when it joins none. */
export function PlaceField({ place, addToPlace, onAddToPlace }: { place: { name: string } | null; addToPlace: boolean; onAddToPlace: (on: boolean) => void }) {
  return (
    <FormField>
      <span className="zr-field-label">{t("newAgent.where.title")}</span>
      {place ? (
        <UseRow alone>
          <Switch isSelected={addToPlace} onChange={onAddToPlace}>{t("newAgent.where.add", { place: place.name })}</Switch>
        </UseRow>
      ) : null}
      {(!place || !addToPlace) && <p className="zr-field-hint m-0">{t("newAgent.where.nowhere")}</p>}
    </FormField>
  )
}

export function AgentForm(props: AgentFormProps) {
  const { fields, sources, onEdit, pending, filled } = props
  const accessId = useId()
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
          <textarea className="zr-input zr-textarea resize-y!" rows={2} maxLength={MAX[key]} placeholder={t("newAgent.descriptionExample")} value={fields[key]} onChange={(e) => onEdit(key, e.target.value)} />
        ) : (
          <input className="zr-input"
            // biome-ignore lint/a11y/noAutofocus: the dialog opens to type the name, unless the assistant is already asking
            autoFocus={key === "name" && !props.assisting} maxLength={MAX[key]} value={fields[key]} onChange={(e) => onEdit(key, e.target.value)} data-testid={`field-${key}`} />
        )}
      </label>
    )
  const choice = { model: fields.model, accountId: null, effort: fields.effort, pinned: true }
  const advanced = (
    <>
      <div className="flex flex-col gap-3">
        {slot(
          "model",
          <div className="zr-field">
            <span className="zr-field-label">{t("newAgent.form.model")}</span>
            <ModelPicker
              value={choice}
              above={false}
              showEffort={false}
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
              <Select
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
          <div role="radiogroup" aria-label={t("newAgent.form.access")} className="flex flex-col gap-1">
            {(props.levels ?? (["workspace", "ask"] as const)).map((mode) => (
              <label key={mode} className="na-choice flex cursor-default items-start gap-2.5 rounded-item border border-border px-3 py-2 text-body-sm">
                <input type="radio" name={accessId} value={mode} checked={fields.access === mode} onChange={() => onEdit("access", mode)} className="mt-0.5 size-4 shrink-0 accent-accent" />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium">{t(LEVEL[mode].label)}</span>
                  <span className="text-small leading-label text-fg-muted">{t(LEVEL[mode].hint)}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
      )}
      <FormField>
        <span id={usesId} className="zr-field-label">{t("newAgent.flow.tools")}</span>
        <Panel role="group" aria-labelledby={usesId} className="flex flex-col">
          <UseRow data-filled={filled("web") || undefined}>
            <Switch isSelected={fields.web} onChange={(on) => onEdit("web", on)}>{t("newAgent.form.web")}</Switch>
          </UseRow>
          <UseRow data-filled={filled("browser") || undefined}>
            <Switch isSelected={fields.browser} onChange={(on) => onEdit("browser", on)}>{t("newAgent.form.browser")}</Switch>
          </UseRow>
          {props.connectors.map((c) => (
            <UseRow key={c.id}>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium [overflow-wrap:anywhere]">{c.name}</span>
                <Dim>{t(c.connected ? "newAgent.form.connected" : "newAgent.form.connectorHint")}</Dim>
              </span>
              {c.connected ? (
                <Select size="sm" label={c.name} value={fields.grants?.[c.id] ?? "none"}
                  options={(c.readOnly ? ["none", "read"] as const : ["none", "read", "write"] as const).map((id) => ({ id, label: t(`agent.perm.level.${id}`) }))}
                  onChange={(value) => props.onGrant(c.id, value === "write" && !c.readOnly ? "write" : value === "read" ? "read" : "none")} />
              ) : <Button size="sm" variant="secondary" onPress={props.onConnect}>{t("newAgent.form.connect")}</Button>}
            </UseRow>
          ))}
        </Panel>
      </FormField>
    </>
  )
  return (
    <div className="na-editor grid min-w-0 gap-6" aria-busy={props.busy || undefined}>
      <div className="flex min-w-0 flex-col gap-4">
        {props.children ?? <h3 className="m-0 flex min-h-8 items-center text-body font-semibold">{t("newAgent.flow.profile")}</h3>}
        <div className="grid min-w-0 grid-cols-2 gap-3 max-[600px]:grid-cols-1">
          {text("name", t("newAgent.form.name"))}
          {text("title", t("newAgent.form.title"))}
        </div>
        {text("description", t("newAgent.form.description"), true)}
        {slot(
          "instructions",
          <label className="zr-field">
            <span className="zr-field-label">{t("newAgent.form.instructions")}</span>
            <textarea className="zr-input zr-textarea resize-y!" rows={7} maxLength={MAX.instructions} placeholder={t("newAgent.instructionsHint")} value={fields.instructions} onChange={(e) => onEdit("instructions", e.target.value)} />
          </label>
        )}
        {props.where}
      </div>
      <div className="na-settings flex min-w-0 flex-col gap-4 max-[600px]:gap-3">
        <h3 className="m-0 flex min-h-8 items-center text-body font-semibold">{t("newAgent.flow.config")}</h3>
        {advanced}
      </div>
    </div>
  )
}
