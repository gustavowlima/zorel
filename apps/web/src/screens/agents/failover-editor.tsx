// Backup models: the models a turn falls back to, in order, when the one before fails before it acts. The page shows a
// setting row (title and note, the summary under them, "Manage" at its end); the dialog edits the list: a grip (drag, or Alt+↑/↓), a model picker, Remove, and Add, which starts
// on the first model no row uses yet. Two subscriptions of one provider in the chain show the terms notice, and the
// owner's Save waits until it is accepted.
import { t } from "@zorel/i18n"
import { Button, Dialog, IconButton, SettingRow, SortableList } from "@zorel/ui"
import { Plus, X } from "lucide-react"
import { useState } from "react"
import { Link } from "react-router"
import { engine } from "../../engine"
import type { ModelCatalog } from "./data.ts"
import { modelLabel } from "./data.ts"
import { ModelField } from "./model-field.tsx"
import { freshTarget, isPerToken, MAX_BACKUPS, type Target } from "./rules.ts"

export function FailoverEditor({ primary, targets, onChange, catalog, accepted, pending, onAccepted, fallsBack }: {
  primary: Target
  targets: Target[]
  onChange: (next: Target[]) => void
  catalog: ModelCatalog
  /** Whether the terms of two subscriptions were accepted before; undefined until read. */
  accepted: boolean | undefined
  /** True while the notice waits for acceptance. */
  pending: boolean
  onAccepted: () => void
  /** An agent's own list: empty, the default list in Settings answers instead. */
  fallsBack: boolean
}) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const full = targets.length >= MAX_BACKUPS
  // Rows keep a key that outlives their place.
  const keyed = targets.map((target, index) => ({ target, key: `${index}:${target.model}` }))
  const accept = () => {
    engine.agents.acceptFailoverTerms().then(onAccepted, (e: Error) => setError(e.message))
  }
  return (
    <div>
      <SettingRow
        title={t("failover.title")}
        hint={t("failover.intro")}
        actions={
          targets.length === 0 ? (
            <span className="ag-hint">
              {fallsBack ? t("failover.usesDefaultShort") : t("failover.emptyDefault")}{" "}
              {fallsBack && <Link to="/settings">{t("failover.openDefaults")}</Link>}
            </span>
          ) : (
            <>
              <ol className="ag-chips" style={{ listStyle: "none", margin: 0, padding: 0 }}>{targets.map((target, i) => <li key={i} className="ag-tag">{i + 1}. {modelLabel(target.model, catalog.models)}</li>)}</ol>
              {full && <span className="ag-hint">{t("failover.max", { max: MAX_BACKUPS })}</span>}
            </>
          )
        }
        control={<Button size="sm" onPress={() => setOpen(true)}>{t("failover.manage")}</Button>}
      />
      {pending && (
        <div className="zr-card" role="alert" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <strong>{t("failover.termsTitle")}</strong>
          <span className="ag-hint">{t("failover.termsBody")}</span>
          <div><Button size="sm" onPress={accept} isDisabled={accepted === undefined}>{t("failover.termsAccept")}</Button></div>
          {error && <p className="ag-error">{error}</p>}
        </div>
      )}
      <Dialog title={t("failover.title")} isOpen={open} onClose={() => setOpen(false)} width={640}>
        <p className="ag-hint">{t("failover.intro")}</p>
        {targets.length > 0 && (
          <SortableList
            label={t("failover.title")}
            items={keyed}
            getKey={(row) => row.key}
            gripLabel={(row, i) => t("failover.reorder", { n: i + 1 }) + ` ${modelLabel(row.target.model, catalog.models)}`}
            onReorder={(keys) => onChange(keys.map((k) => keyed.find((r) => r.key === k)!.target))}
          >
            {(row, i) => (
              <>
                <ModelField label={`${t("failover.title")} ${i + 1}`} value={{ ...row.target, effort: null }} withEffort={false} catalog={catalog} onChange={(c) => onChange(targets.map((x, at) => (at === i ? { model: c.model, accountId: c.accountId } : x)))} />
                {isPerToken(row.target.model, catalog.models) && <span className="ag-hint">{t("failover.perToken")}</span>}
                <IconButton icon={X} label={t("failover.remove")} onPress={() => onChange(targets.filter((_, at) => at !== i))} />
              </>
            )}
          </SortableList>
        )}
        <div className="ag-actions" style={{ justifyContent: "space-between" }}>
          <Button size="sm" isDisabled={full} onPress={() => onChange([...targets, freshTarget(primary.model, targets, catalog.models)])}><Plus size={14} aria-hidden />{t("failover.addModel")}</Button>
          <Button size="sm" onPress={() => setOpen(false)}>{t("common.close")}</Button>
        </div>
      </Dialog>
    </div>
  )
}
