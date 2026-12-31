// A model to pick: the model, the account it runs on (when its provider has more than one) and, for a primary model, its
// reasoning effort. Ready models come first; one that isn't set up says so.
import { t } from "@zorel/i18n"
import { Select } from "@zorel/ui"
import { modelLabel, providerLabel, type ModelCatalog } from "./data"
import { modelName } from "./rules"
import type { Effort } from "./types"

export interface ModelChoice {
  model: string
  accountId: string | null
  effort: Effort | null
}

const ACCOUNT_PROVIDER: Record<string, string> = { "claude-cli": "claude", "codex-cli": "codex", antigravity: "antigravity" }
const EFFORTS = ["", "low", "medium", "high", "max"] as const

export function ModelField({ value, onChange, catalog, withEffort, label }: { value: ModelChoice; onChange: (next: ModelChoice) => void; catalog: ModelCatalog; withEffort: boolean; label: string }) {
  const { models, accounts } = catalog
  const ready = [...models].filter((m) => !m.id.endsWith("…")).sort((a, b) => Number(!a.available) - Number(!b.available))
  const option = (id: string) => ({ id, label: modelName(id, models), group: providerLabel(id) })
  const options = ready.map((m) => ({ ...option(m.id), hint: m.available ? undefined : t("model.unavailable") }))
  // A model that is not in the list (an older one, a custom id) stays pickable as what it is.
  if (!options.some((o) => o.id === value.model)) options.unshift({ ...option(value.model), hint: undefined })
  const provider = ACCOUNT_PROVIDER[value.model.split("/")[0] ?? ""]
  const mine = provider ? accounts.filter((a) => a.provider === provider) : []
  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 [&>.zr-select]:min-w-0 [&>.zr-select]:max-w-full">
      <Select label={label} options={options} display={modelLabel(value.model, models)} value={value.model} onChange={(model) => onChange({ ...value, model, accountId: null })} />
      {mine.length > 1 && (
        <Select
          label={t("model.accounts")}
          options={[{ id: "", label: t("accounts.default") }, ...mine.map((a) => ({ id: a.id, label: a.label }))]}
          value={value.accountId ?? ""}
          onChange={(id) => onChange({ ...value, accountId: id === "" ? null : id })}
        />
      )}
      {withEffort && (
        <Select
          label={t("model.effort")}
          options={EFFORTS.map((e) => ({ id: e, label: e === "" ? t("model.effortLevel.default") : t(`model.effortLevel.${e}`) }))}
          value={value.effort ?? ""}
          onChange={(id) => onChange({ ...value, effort: id === "" ? null : (id as Effort) })}
        />
      )}
    </div>
  )
}
