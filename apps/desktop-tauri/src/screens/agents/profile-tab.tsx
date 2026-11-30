// Agent page › Profile: who it is (name, role, description, its colour, the teams it belongs to), its model and backup
// models, its token limits (applied at once) and its instructions. The fields are a draft that Save (in the head) saves; a
// new agent has no limits or colour yet. Zorel's profile is its model only: the engine refuses the rest.
import { t } from "@zorel/i18n"
import { formatCompact } from "@zorel/i18n"
import { Field, Section, Select, SettingRow, SettingsGroup, Switch } from "@zorel/ui"
import { Check } from "lucide-react"
import { useState } from "react"
import { engine } from "../../engine"
import { ColorField } from "./color-field.tsx"
import type { ModelCatalog } from "./data.ts"
import { FailoverEditor } from "./failover-editor.tsx"
import { ModelField } from "./model-field.tsx"
import { DESCRIPTION_MAX, type Draft, INSTRUCTIONS_MAX, limitValues, MONTHLY, NAME_MAX, PER_REPLY, TITLE_MAX, teamsHere, toggleMember } from "./rules.ts"
import type { Agent, AgentTeam } from "./types.ts"
import { refusal } from "./ui.tsx"

interface ProfileProps {
  agent: Agent | undefined
  position: number
  draft: Draft
  setDraft: (next: Draft) => void
  changed: boolean
  zorel: boolean
  catalog: ModelCatalog
  teams: readonly AgentTeam[]
  /** The project the agent lives in (a new one: where it is made). */
  home: string | null
  terms: { accepted: boolean | undefined; pending: boolean; onAccepted: () => void }
}

/** A token limit's select: written at once, as the web writes it. */
function LimitSelect({ agent, field, steps, current, label }: { agent: Agent; field: "monthlyTokens" | "replyTokens"; steps: readonly number[]; current: number | null; label: string }) {
  const [error, setError] = useState<string | null>(null)
  const values = limitValues(steps, current)
  const id = (v: number | null) => (v === null ? "" : String(v))
  return (
    <>
      <Select
        label={label}
        value={id(current)}
        options={values.map((v) => ({ id: id(v), label: v === null ? t("agent.noLimit") : t("agent.tokens", { n: formatCompact(v) }) }))}
        onChange={(picked) => engine.agents.update(agent.id, { [field]: picked === "" ? null : Number(picked) }).catch((e: unknown) => setError(refusal(e, t("agent.saveFailed"))))}
      />
      {error && <p className="ag-error" role="alert">{error}</p>}
    </>
  )
}

export function ProfileTab({ agent, position, draft, setDraft, changed, zorel, catalog, teams, home, terms }: ProfileProps) {
  const [colorError, setColorError] = useState<string | null>(null)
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
  if (zorel) {
    return (
      <Section title={t("agent.brain")}>
        <SettingsGroup><SettingRow title={t("agent.model")} hint={t("agent.modelHint")} control={model} /></SettingsGroup>
      </Section>
    )
  }
  const here = teamsHere(teams, home)
  return (
    <div className="ag-page" style={{ gap: 24, padding: 0 }}>
      <Section title={t("agent.identity")} action={agent && !changed ? <span className="ag-saved"><Check size={12} aria-hidden />{t("agent.saved")}</span> : undefined}>
        <div className="ag-card">
          <div className="ag-grid2">
            <Field label={t("agent.name")} value={draft.name} onChange={(name) => set({ name })} maxLength={NAME_MAX} />
            <Field label={t("agent.role")} description={t("agent.titleHint")} placeholder={t("agent.titlePlaceholder")} value={draft.title} onChange={(title) => set({ title })} maxLength={TITLE_MAX} />
          </div>
          <Field multiline label={t("agent.description")} description={t("agent.descriptionHint")} placeholder={t("agent.descriptionPlaceholder")} value={draft.description} onChange={(description) => set({ description })} maxLength={DESCRIPTION_MAX} />
          {agent && (
            <>
              <ColorField color={agent.color} position={position} onPick={(key) => engine.agents.update(agent.id, { color: key }).then(() => setColorError(null), (e: unknown) => setColorError(refusal(e, t("agent.saveFailed"))))} />
              {colorError && <p className="ag-error" role="alert">{colorError}</p>}
            </>
          )}
          {here.length > 0 && (
            <div className="ag-section">
              <h3 className="ag-setting-title" style={{ margin: 0 }}>{t("teams.pick")}</h3>
              <div className="ag-settings">
                {here.map((team) => (
                  <div key={team.id} className="ag-setting">
                    <Switch isSelected={draft.teams.includes(team.id)} onChange={(on) => set({ teams: toggleMember(draft.teams, team.id, on) })}>
                      <span className="ag-setting-text"><span className="ag-setting-title">{team.name}</span><span className="ag-setting-hint">@{team.handle}</span></span>
                    </Switch>
                  </div>
                ))}
              </div>
              <span className="ag-hint">{t("teams.pickHint")}</span>
            </div>
          )}
        </div>
      </Section>
      <Section title={t("agent.brain")}>
        <SettingsGroup>
          <SettingRow title={t("agent.model")} hint={t("agent.modelHint")} control={model} />
          <div>
            <div className="ag-setting-body" style={{ paddingBottom: 0 }}>
              <span className="ag-setting-title">{t("failover.title")}</span>
              <span className="ag-setting-hint">{t("failover.intro")}</span>
            </div>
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
          </div>
          {agent && (
            <>
              <SettingRow title={t("agent.monthlyLimit")} hint={t("agent.monthlyLimitHint")} control={<LimitSelect agent={agent} field="monthlyTokens" steps={MONTHLY} current={agent.monthlyTokens} label={t("agent.monthlyLimit")} />} />
              <SettingRow title={t("agent.replyLimit")} hint={t("agent.replyLimitHint")} control={<LimitSelect agent={agent} field="replyTokens" steps={PER_REPLY} current={agent.replyTokens} label={t("agent.replyLimit")} />} />
            </>
          )}
        </SettingsGroup>
      </Section>
      <Section title={t("agent.instructions")} note={t("agent.roleHint")}>
        <Field multiline label={t("agent.instructions")} value={draft.instructions} onChange={(instructions) => set({ instructions })} maxLength={INSTRUCTIONS_MAX} />
      </Section>
    </div>
  )
}
