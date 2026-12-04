// Settings › General › Backup models (ARCHITECTURE §6.1; ported from settings/backups.rs and screens/failover.rs): the default
// list every agent whose own list is empty falls back to, in order. The page shows a read-only summary; "Manage" opens the
// editor: a grip (drag, or Alt+↑/↓), a model picker, remove, and Add, which starts a fresh row on the first model no row uses
// yet; the list holds 8 at most. Two subscriptions of one provider in the chain show the terms notice, and the save waits
// until it is accepted. It saves as it changes. The editor is exported for the agent page's own list.
import { t } from "@zorel/i18n"
import { Button, Dialog, IconButton, SortableList, SettingsGroup } from "@zorel/ui"
import { AlertCircle, Plus, X } from "lucide-react"
import { useRef, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../../engine"
import { useResource } from "../../../state/resource"
import { freshTarget, isPerToken, MAX_BACKUPS, termsPending, type Target } from "../../agents/rules"
import { ModelPicker } from "../../chat/model-picker"
import { modelName } from "../../../shell/labels"
import { Loaded } from "../../../components/loaded"
import type { ModelInfo, ProviderAccount } from "./types"

interface Row {
  key: string
  target: Target
}

/** The terms look at the whole chain, primary included; the default list belongs to no model, so its first row stands for the primary. */
function pendingTerms(targets: readonly Target[], primary: Target | undefined, accounts: readonly ProviderAccount[], accepted: boolean): boolean {
  if (primary) return termsPending(primary, targets, accounts, accepted)
  const [first, ...rest] = targets
  return first !== undefined && termsPending(first, rest, accounts, accepted)
}

interface FailoverEditorProps {
  targets: readonly Target[]
  /** The list changed (a row added, removed, moved or re-picked): save it, unless `pending`. */
  onChange: (targets: Target[]) => void
  models: readonly ModelInfo[]
  accounts: readonly ProviderAccount[]
  /** The agent's own primary model, when the editor is an agent's; none: the default list in Settings. */
  primary?: Target
  accepted: boolean
  onAccept: () => void
  /** An agent's own list: empty, it says the default list in Settings is used, with a link there. */
  fallsBack?: boolean
  onOpenDefaults?: () => void
  /** A row's "Set up" (its provider's id): the host opens that provider's page. */
  onSetUp?: (provider: string) => void
}

let counter = 0
const keyed = (target: Target): Row => ({ key: `backup-${(counter += 1)}`, target })

export function FailoverEditor({ targets, onChange, models, accounts, primary, accepted, onAccept, fallsBack, onOpenDefaults, onSetUp }: FailoverEditorProps) {
  // Rows keep a key that outlives their place; the keys follow the list the host holds.
  const rows = useRef<Row[]>([])
  const pool = [...rows.current]
  rows.current = targets.map((target) => {
    const at = pool.findIndex((r) => r.target === target)
    return at >= 0 ? pool.splice(at, 1)[0]! : keyed(target)
  })
  const [managing, setManaging] = useState(false)
  const list = rows.current
  const full = list.length >= MAX_BACKUPS
  const pending = pendingTerms(targets, primary, accounts, accepted)
  const emit = (next: Row[]) => onChange(next.map((r) => r.target))
  const add = () => !full && emit([...list, keyed(freshTarget(primary?.model ?? "", targets, models))])
  const remove = (key: string) => emit(list.filter((r) => r.key !== key))
  const reorder = (keys: string[]) => emit(keys.map((k) => list.find((r) => r.key === k)!))
  const pickModel = (key: string, choice: { model: string; accountId: string | null }) =>
    emit(list.map((r) => (r.key === key ? { key, target: { model: choice.model, accountId: choice.accountId } } : r)))

  return (
    <div className="zb-field-block" style={{ gap: 8, padding: "8px 0" }}>
      <div className="zb-actions" style={{ justifyContent: "space-between", gap: 16 }}>
        {list.length === 0 ? (
          <span className="zb-muted">
            {fallsBack ? t("failover.usesDefaultShort") : t("failover.emptyDefault")}
            {fallsBack && onOpenDefaults && <button type="button" className="zb-linklike" onClick={onOpenDefaults} data-testid="failover-open-defaults">{t("failover.openDefaults")}</button>}
          </span>
        ) : <span />}
        <span className="zb-actions">
          {full && <span className="zb-muted">{t("failover.max", { max: MAX_BACKUPS })}</span>}
          <Button size="sm" onPress={() => setManaging(true)} data-testid="failover-manage">{t("failover.manage")}</Button>
        </span>
      </div>
      {pending && (
        <div className="zb-panel zb-field-block" style={{ gap: 8 }} role="alert" data-testid="failover-terms">
          <span className="zb-actions" style={{ fontWeight: 500 }}><AlertCircle size={16} aria-hidden style={{ color: "var(--color-warning)" }} />{t("failover.termsTitle")}</span>
          <span className="zb-muted">{t("failover.termsBody")}</span>
          <div><Button size="sm" onPress={onAccept} data-testid="failover-terms-accept">{t("failover.termsAccept")}</Button></div>
        </div>
      )}
      {managing && (
        <Dialog title={t("failover.title")} isOpen onClose={() => setManaging(false)} width={560}>
          <p className="zb-muted">{t("failover.intro")}</p>
          {list.length > 0 && (
            <SortableList
              label={t("failover.title")}
              items={list}
              getKey={(r) => r.key}
              gripLabel={(r, i) => t("failover.reorder", { n: i + 1 })}
              onReorder={reorder}
            >
              {(r, i) => (
                <>
                  <span className="zb-muted" style={{ width: 20, textAlign: "right" }}>{i + 1}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <ModelPicker value={{ model: r.target.model, accountId: r.target.accountId, effort: null, pinned: true }} onChange={(c) => pickModel(r.key, c)} above={false} onSetUp={onSetUp} />
                  </span>
                  {isPerToken(r.target.model, models) && <span className="zb-muted" data-testid={`failover-per-token-${i}`}>{t("failover.perToken")}</span>}
                  <IconButton icon={X} label={`${t("failover.remove")} ${modelName(r.target.model, models)}`} onPress={() => remove(r.key)} />
                </>
              )}
            </SortableList>
          )}
          <div className="zb-actions" style={{ justifyContent: "space-between" }}>
            <Button size="sm" isDisabled={full} onPress={add} data-testid="failover-manage-add"><Plus size={14} aria-hidden />{t("failover.addModel")}</Button>
            <Button onPress={() => setManaging(false)}>{t("common.close")}</Button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

/** The group in General: the default list as the preferences hold it, saved as it changes unless the terms wait. */
export default function Backups() {
  const prefs = useResource(engine.settings.preferences)
  const models = useResource(engine.settings.models)
  const accounts = useResource(engine.settings.accounts)
  const navigate = useNavigate()
  return (
    <>
      <SettingsGroup title={t("failover.title")} hint={t("failover.globalIntro")}>
        <Loaded resource={prefs.state} reload={prefs.reload}>
          {(p) => (
            <DefaultList
              initial={p.failover.map((f) => ({ model: f.model, accountId: f.accountId }))}
              accepted={p.failoverTermsAcceptedAt !== null}
              models={models.state.kind === "ready" ? models.state.data : []}
              accounts={accounts.state.kind === "ready" ? accounts.state.data : []}
              onSetUp={(provider) => navigate(`/settings/providers/${provider}`)}
            />
          )}
        </Loaded>
      </SettingsGroup>
    </>
  )
}

function DefaultList({ initial, accepted: wasAccepted, models, accounts, onSetUp }: { initial: Target[]; accepted: boolean; models: readonly ModelInfo[]; accounts: readonly ProviderAccount[]; onSetUp: (provider: string) => void }) {
  const [targets, setTargets] = useState<Target[]>(initial)
  const [accepted, setAccepted] = useState(wasAccepted)
  const save = (list: Target[]) => engine.settingsB.setFailover(list).catch((e: unknown) => console.error("failover", e))
  const change = (next: Target[]) => {
    setTargets(next)
    // The save waits while the terms do ("I understand" saves it).
    if (!pendingTerms(next, undefined, accounts, accepted)) void save(next)
  }
  return (
    <FailoverEditor
      targets={targets}
      onChange={change}
      models={models}
      accounts={accounts}
      accepted={accepted}
      onAccept={() => void engine.settingsB.acceptFailoverTerms().then(() => (setAccepted(true), save(targets)), (e: unknown) => console.error("terms", e))}
      onSetUp={onSetUp}
    />
  )
}
