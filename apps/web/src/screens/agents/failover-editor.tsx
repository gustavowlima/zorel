// Backup models: the models a turn falls back to, in order, when the one before fails before it acts. The page shows a
// setting row (title and note, the summary under them, "Manage" at its end); the dialog edits the list: a grip (drag, or Alt+↑/↓), a model picker, Remove, and Add, which starts
// on the first model no row uses yet. Two subscriptions of one provider in the chain show the terms notice, and the
// owner's Save waits until it is accepted.
import { t } from "@zorel/i18n"
import { Button, Card, Dialog, IconButton, SettingRow, SortableList } from "@zorel/ui"
import { Plus, Close } from "@zorel/icons"
import { useState } from "react"
import { Link } from "react-router"
import { engine } from "../../engine"
import type { ModelCatalog } from "./data.ts"
import { modelLabel } from "./data.ts"
import { ModelField } from "./model-field.tsx"
import { freshTarget, isPerToken, MAX_BACKUPS, type Target } from "./rules.ts"
import { Actions, Chips, ErrorText, Hint, Tag } from "./ui.tsx"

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
            <Hint as="span">
              {fallsBack ? t("failover.usesDefaultShort") : t("failover.emptyDefault")}{" "}
              {fallsBack && <Link to="/settings">{t("failover.openDefaults")}</Link>}
            </Hint>
          ) : (
            <>
              <Chips as="ol" className="m-0 list-none p-0">{keyed.map(({ target, key }, i) => <Tag key={key} as="li">{i + 1}. {modelLabel(target.model, catalog.models)}</Tag>)}</Chips>
              {full && <Hint as="span">{t("failover.max", { max: MAX_BACKUPS })}</Hint>}
            </>
          )
        }
        control={<Button size="sm" onPress={() => setOpen(true)}>{t("failover.manage")}</Button>}
      />
      {pending && (
        <Card role="alert" className="flex flex-col gap-2">
          <strong>{t("failover.termsTitle")}</strong>
          <Hint as="span">{t("failover.termsBody")}</Hint>
          <div><Button size="sm" onPress={accept} isDisabled={accepted === undefined}>{t("failover.termsAccept")}</Button></div>
          {error && <ErrorText>{error}</ErrorText>}
        </Card>
      )}
      <Dialog title={t("failover.title")} isOpen={open} onClose={() => setOpen(false)} size="lg">
        <Hint>{t("failover.intro")}</Hint>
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
                {isPerToken(row.target.model, catalog.models) && <Hint as="span">{t("failover.perToken")}</Hint>}
                <IconButton icon={Close} label={t("failover.remove")} onPress={() => onChange(targets.filter((_, at) => at !== i))} />
              </>
            )}
          </SortableList>
        )}
        <Actions className="justify-between">
          <Button size="sm" isDisabled={full} onPress={() => onChange([...targets, freshTarget(primary.model, targets, catalog.models)])}><Plus size={16} aria-hidden />{t("failover.addModel")}</Button>
          <Button size="sm" onPress={() => setOpen(false)}>{t("common.close")}</Button>
        </Actions>
      </Dialog>
    </div>
  )
}
