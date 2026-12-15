// Agent page › Profile, in this order: who it is (its avatar with a live preview and its colour, saved at once; name, role,
// description, the teams it belongs to), its instructions, its model and backup models, its token limits (free fields in their own
// section, applied at once). The fields are a draft that Save (in the head) saves; a
// new agent has no limits or colour yet. Zorel's profile is its model only: the engine refuses the rest.
import { BUDGET_PERIODS, type BudgetPeriod } from "@zorel/client"
import { t } from "@zorel/i18n"
import { AgentFace, Field, Section, Select, SettingRow, SettingsGroup, Switch } from "@zorel/ui"
import { Check } from "@zorel/icons"
import { useEffect, useState } from "react"
import { engine } from "../../engine"
import { ColorField } from "./color-field.tsx"
import type { ModelCatalog } from "./data.ts"
import { FailoverEditor } from "./failover-editor.tsx"
import { ModelField } from "./model-field.tsx"
import { DESCRIPTION_MAX, type Draft, INSTRUCTIONS_MAX, NAME_MAX, parseLimit, TITLE_MAX, toggleMember } from "./rules.ts"
import { PERIOD_LABEL } from "./budget-period.ts"
import type { Agent, AgentTeam } from "./types.ts"
import { Setting, SettingList } from "./setting.tsx"
import { ErrorText, FormCard, TwoCols, refusal } from "./ui.tsx"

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
function LimitField({ agent, field, label, hint, className }: { agent: Agent; field: "tokenBudget" | "replyTokens"; label: string; hint: string; className?: string }) {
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
      className={className}
      label={label}
      description={hint}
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
  const model = (
    <ModelField
      label={t("agent.model")}
      catalog={catalog}
      withEffort
      value={{ model: draft.model, accountId: draft.accountId, effort: draft.effort }}
      onChange={(c) => set({ model: c.model, accountId: c.accountId, effort: c.effort })}
    />
  )
  const here = teams // any team can hold any teammate (spec 041)
  return (
    <div className="flex flex-col gap-6">
      <Section title={t("agent.identity")} action={agent && !changed ? <span className="inline-flex h-6 items-center gap-1 rounded-control bg-success-soft px-2.5 text-small font-medium text-success"><Check size={16} aria-hidden />{t("agent.saved")}</span> : undefined}>
        <FormCard>
          <div className="flex flex-wrap items-center gap-6">
            <AgentFace name={draft.name} color={agent?.color} position={position} size={72} />
            {agent && (
              <ColorField color={agent.color} position={position} onPick={(key) => engine.agents.update(agent.id, { color: key }).then(() => setColorError(null), (e: unknown) => setColorError(refusal(e, t("agent.saveFailed"))))} />
            )}
          </div>
          {colorError && <ErrorText role="alert">{colorError}</ErrorText>}
          <TwoCols>
            <Field label={t("agent.name")} value={draft.name} onChange={(name) => set({ name })} maxLength={NAME_MAX} />
            <Field label={t("agent.role")} description={t("agent.titleHint")} placeholder={t("agent.titlePlaceholder")} value={draft.title} onChange={(title) => set({ title })} maxLength={TITLE_MAX} />
          </TwoCols>
          <Field multiline label={t("agent.description")} description={t("agent.descriptionHint")} placeholder={t("agent.descriptionPlaceholder")} value={draft.description} onChange={(description) => set({ description })} maxLength={DESCRIPTION_MAX} />
          {here.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-col"><Setting.Title>{t("teams.pick")}</Setting.Title><Setting.Hint>{t("teams.pickHint")}</Setting.Hint></div>
              <SettingList>
                {here.map((team) => (
                  <Setting key={team.id}>
                    <Switch isSelected={draft.teams.includes(team.id)} onChange={(on) => set({ teams: toggleMember(draft.teams, team.id, on) })}>
                      <Setting.Text><Setting.Title>{team.name}</Setting.Title><Setting.Hint>@{team.handle}</Setting.Hint></Setting.Text>
                    </Switch>
                  </Setting>
                ))}
              </SettingList>
            </div>
          )}
        </FormCard>
      </Section>
      <Section title={t("agent.instructions")} note={t("agent.roleHint")}>
        <Field multiline label={t("agent.instructions")} value={draft.instructions} onChange={(instructions) => set({ instructions })} maxLength={INSTRUCTIONS_MAX} />
      </Section>
      <Section title={t("agent.brain")}>
        <SettingsGroup>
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
      </Section>
      {agent && (
        <Section title={t("agent.limits")}>
          <FormCard className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
            <div className="flex items-start gap-3">
              <LimitField agent={agent} field="tokenBudget" label={t("agent.budget")} hint={t("agent.budgetHint")} className="min-w-0 flex-1" />
              <div className="flex flex-none flex-col gap-1.5">
                <span className="text-small font-medium text-fg-secondary">{t("agent.budgetPeriod")}</span>
                <Select
                  label={t("agent.budgetPeriod")}
                  options={periodOptions}
                  value={agent.budgetPeriod}
                  onChange={(id) => engine.agents.update(agent.id, { budgetPeriod: id as BudgetPeriod }).then(() => setPeriodError(null), (e: unknown) => setPeriodError(refusal(e, t("agent.saveFailed"))))}
                />
                {periodError && <ErrorText role="alert">{periodError}</ErrorText>}
              </div>
            </div>
            <LimitField agent={agent} field="replyTokens" label={t("agent.replyLimit")} hint={t("agent.replyLimitHint")} />
          </FormCard>
        </Section>
      )}
    </div>
  )
}
