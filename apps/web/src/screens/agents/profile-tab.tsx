// Agent page › Profile, in this order: who it is (its avatar with a live preview and its colour, saved at once; name, role,
// description, the teams it belongs to), its instructions, its model and backup models, its token limits (free fields in their own
// section, applied at once). The fields are a draft that Save (in the head) saves; a
// new agent has no limits or colour yet. Zorel's profile is its model only: the engine refuses the rest.
import { t } from "@zorel/i18n"
import { AgentFace, Field, Section, Select, SettingRow, SettingsGroup, Switch } from "@zorel/ui"
import { Check } from "lucide-react"
import { useEffect, useState } from "react"
import { engine } from "../../engine"
import { ColorField } from "./color-field.tsx"
import type { ModelCatalog } from "./data.ts"
import { FailoverEditor } from "./failover-editor.tsx"
import { ModelField } from "./model-field.tsx"
import { DESCRIPTION_MAX, type Draft, INSTRUCTIONS_MAX, NAME_MAX, parseLimit, TITLE_MAX, toggleMember } from "./rules.ts"
import type { Agent, AgentTeam } from "./types.ts"
import { refusal } from "./ui.tsx"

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
function LimitField({ agent, field, label, hint }: { agent: Agent; field: "monthlyTokens" | "replyTokens"; label: string; hint: string }) {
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
    <div className="ag-page" style={{ gap: 24, padding: 0 }}>
      <Section title={t("agent.identity")} action={agent && !changed ? <span className="ag-saved"><Check size={12} aria-hidden />{t("agent.saved")}</span> : undefined}>
        <div className="ag-card">
          <div className="ag-avatar">
            <AgentFace name={draft.name} color={agent?.color} position={position} size={72} />
            {agent && (
              <ColorField color={agent.color} position={position} onPick={(key) => engine.agents.update(agent.id, { color: key }).then(() => setColorError(null), (e: unknown) => setColorError(refusal(e, t("agent.saveFailed"))))} />
            )}
          </div>
          {colorError && <p className="ag-error" role="alert">{colorError}</p>}
          <div className="ag-grid2">
            <Field label={t("agent.name")} value={draft.name} onChange={(name) => set({ name })} maxLength={NAME_MAX} />
            <Field label={t("agent.role")} description={t("agent.titleHint")} placeholder={t("agent.titlePlaceholder")} value={draft.title} onChange={(title) => set({ title })} maxLength={TITLE_MAX} />
          </div>
          <Field multiline label={t("agent.description")} description={t("agent.descriptionHint")} placeholder={t("agent.descriptionPlaceholder")} value={draft.description} onChange={(description) => set({ description })} maxLength={DESCRIPTION_MAX} />
          {here.length > 0 && (
            <div className="ag-section">
              <div className="ag-label"><span className="ag-setting-title">{t("teams.pick")}</span><span className="ag-setting-hint">{t("teams.pickHint")}</span></div>
              <div className="ag-settings">
                {here.map((team) => (
                  <div key={team.id} className="ag-setting">
                    <Switch isSelected={draft.teams.includes(team.id)} onChange={(on) => set({ teams: toggleMember(draft.teams, team.id, on) })}>
                      <span className="ag-setting-text"><span className="ag-setting-title">{team.name}</span><span className="ag-setting-hint">@{team.handle}</span></span>
                    </Switch>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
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
          <div className="ag-card ag-grid2">
            <LimitField agent={agent} field="monthlyTokens" label={t("agent.monthlyLimit")} hint={t("agent.monthlyLimitHint")} />
            <LimitField agent={agent} field="replyTokens" label={t("agent.replyLimit")} hint={t("agent.replyLimitHint")} />
          </div>
        </Section>
      )}
    </div>
  )
}
