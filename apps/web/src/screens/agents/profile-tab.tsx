// Agent page › Profile, in this order: who it is (its avatar with a live preview and its colour, saved at once on an agent that exists; name, role,
// description, the teams it belongs to), its instructions, its model and backup models, its token limits (free fields in their own
// section, applied at once). The fields are a draft that Save (in the head) saves; a
// new agent has no limits yet. Zorel's profile is its model only: the engine refuses the rest.
import { BUDGET_PERIODS, type BudgetPeriod } from "@zorel/client"
import { t } from "@zorel/i18n"
import { AgentFace, Field, Section, Select, SettingRow, SettingsGroup, Switch } from "@zorel/ui"
import { useEffect, useState } from "react"
import { engine } from "../../engine"
import { ColorField } from "./color-field"
import type { ModelCatalog } from "./data"
import { FailoverEditor } from "./failover-editor"
import { ModelField } from "./model-field"
import { DESCRIPTION_MAX, type Draft, INSTRUCTIONS_MAX, NAME_MAX, parseLimit, TITLE_MAX, toggleMember } from "./rules"
import { PERIOD_LABEL } from "./budget-period"
import type { Agent, AgentTeam } from "./types"
import { ErrorText, refusal } from "./ui"

interface ProfileProps {
  agent: Agent | undefined
  position: number
  draft: Draft
  setDraft: (next: Draft) => void
  changed: boolean
  catalog: ModelCatalog
  teams: readonly AgentTeam[]
  /** The project the agent lives in (a new one: where it is made). */
  terms: { accepted: boolean | undefined; pending: boolean; onAccepted: () => void }
}

/** A token limit as a free field: digits only, empty is no limit; written at once when it loses focus or on Enter, as the web writes it. */
function LimitField({ agent, field, label }: { agent: Agent; field: "tokenBudget" | "replyTokens"; label: string }) {
  const current = agent[field]
  const shown = current === null ? "" : String(current)
  const [text, setText] = useState(shown)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { setText(shown) }, [shown]) // the saved value changed elsewhere (a restored version, another window)
  const commit = () => {
    const limit = parseLimit(text)
    if (limit === undefined) return setError(t("agent.limitInvalid"))
    setError(null)
    if (limit !== current) engine.agents.update(agent.id, { [field]: limit }).catch((e: unknown) => setError(refusal(e, t("agent.saveFailed"))))
  }
  return (
    <Field
      className="w-40 max-w-full"
      size="sm"
      label={label}
      hideLabel
      placeholder={t("agent.noLimit")}
      inputMode="numeric"
      value={text}
      onChange={(v) => { setText(v.replace(/\D/g, "")); setError(null) }}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") commit() }}
      {...(error ? { error } : {})}
    />
  )
}

export function ProfileTab({ agent, position, draft, setDraft, changed, catalog, teams, terms }: ProfileProps) {
  const [colorError, setColorError] = useState<string | null>(null)
  const [periodError, setPeriodError] = useState<string | null>(null)
  const periodOptions = BUDGET_PERIODS.map((p) => ({ id: p, label: t(PERIOD_LABEL[p]) }))
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch })
  // Shown as it is picked: the list comes back with it a moment later.
  const [picked, setPicked] = useState<string>()
  const saved = agent?.color
  useEffect(() => setPicked((p) => (p === saved ? undefined : p)), [saved])
  const color = agent ? (picked ?? saved) : draft.color
  const pickColor = (key: string) => {
    if (!agent) return set({ color: key })
    setPicked(key)
    engine.agents.update(agent.id, { color: key }).then(() => setColorError(null), (e: unknown) => {
      setPicked(undefined)
      setColorError(refusal(e, t("agent.saveFailed")))
    })
  }
  const model = (
    <ModelField
      label={t("agent.model")}
      catalog={catalog}
      withEffort
      value={{ model: draft.model, accountId: draft.accountId, effort: draft.effort }}
      onChange={(c) => set({ model: c.model, accountId: c.accountId, effort: c.effort })}
    />
  )
  return (
    <>
      <SettingsGroup title={t("agent.identity")} action={agent && !changed ? <span className="text-small text-fg-muted">{t("agent.saved")}</span> : undefined}>
        <div className="flex flex-col gap-4 py-4">
          <div className="flex flex-wrap items-center gap-4">
            <AgentFace name={draft.name} color={color} position={position} size={56} />
            <ColorField color={color} position={position} onPick={pickColor} />
          </div>
          {colorError && <ErrorText role="alert">{colorError}</ErrorText>}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-4">
            <Field label={t("agent.name")} value={draft.name} onChange={(name) => set({ name })} maxLength={NAME_MAX} />
            <Field label={t("agent.role")} placeholder={t("agent.titlePlaceholder")} value={draft.title} onChange={(title) => set({ title })} maxLength={TITLE_MAX} />
          </div>
          <Field multiline inputClassName="min-h-16" label={t("agent.description")} description={t("agent.descriptionHint")} placeholder={t("agent.descriptionPlaceholder")} value={draft.description} onChange={(description) => set({ description })} maxLength={DESCRIPTION_MAX} />
        </div>
      </SettingsGroup>
      {teams.length > 0 && (
        <SettingsGroup title={t("teams.pick")}>
          {teams.map((team) => (
            <SettingRow key={team.id} title={team.name} hint={`@${team.handle}`}
              control={<Switch aria-label={team.name} isSelected={draft.teams.includes(team.id)} onChange={(on) => set({ teams: toggleMember(draft.teams, team.id, on) })}>{""}</Switch>} />
          ))}
        </SettingsGroup>
      )}
      <Section title={t("agent.instructions")}>
        <Field multiline hideLabel inputClassName="min-h-36" placeholder={t("agent.roleHint")} label={t("agent.instructions")} value={draft.instructions} onChange={(instructions) => set({ instructions })} maxLength={INSTRUCTIONS_MAX} />
      </Section>
      <SettingsGroup title={t("agent.brain")}>
        <SettingRow title={t("agent.model")} hint={t("agent.modelHint")} control={model} />
        <FailoverEditor
          primary={{ model: draft.model, accountId: draft.accountId }}
          targets={draft.backups}
          onChange={(backups) => set({ backups })}
          catalog={catalog}
          accepted={terms.accepted}
          pending={terms.pending}
          onAccepted={terms.onAccepted}
          fallsBack
        />
      </SettingsGroup>
      {agent && (
        <SettingsGroup title={t("agent.limits")}>
          <SettingRow title={t("agent.budget")} hint={t("agent.budgetHint")}
            control={<LimitField agent={agent} field="tokenBudget" label={t("agent.budget")} />} />
          <SettingRow title={t("agent.budgetPeriod")}
            control={<div className="flex flex-col gap-1">
              <Select size="sm" label={t("agent.budgetPeriod")} options={periodOptions} value={agent.budgetPeriod}
                onChange={(id) => engine.agents.update(agent.id, { budgetPeriod: id as BudgetPeriod }).then(() => setPeriodError(null), (e: unknown) => setPeriodError(refusal(e, t("agent.saveFailed"))))} />
              {periodError && <ErrorText role="alert">{periodError}</ErrorText>}
            </div>} />
          <SettingRow title={t("agent.replyLimit")} hint={t("agent.replyLimitHint")}
            control={<LimitField agent={agent} field="replyTokens" label={t("agent.replyLimit")} />} />
        </SettingsGroup>
      )}
    </>
  )
}
