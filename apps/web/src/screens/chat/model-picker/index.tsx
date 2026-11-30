// The model picker (GPUI `model_picker.rs`, prototype "Choose model"): the composer's model as a quiet pill (the
// provider's mark, the model's name, the account when there are several). It opens a float with a rail of accounts and
// providers, the selected one's models (or a search across all of them), a field for any model id on API providers and,
// for engines that reason, the level as a segmented choice. Picking closes it. Where `automatic` is offered the list's
// first row is "Automatic": each agent answers with its own model (not pinned).
import { t, type MessageKey } from "@zorel/i18n"
import { Button, Popover } from "@zorel/ui"
import { Button as AriaButton } from "react-aria-components"
import { Check, ChevronDown, Settings } from "lucide-react"
import { useMemo, useState } from "react"
import { engine } from "../../../engine"
import { useResource } from "../../../state/resource"
import "./model-picker.css"
import {
  EFFORTS,
  entries,
  entryOf,
  modelName,
  noteOf,
  pick,
  providerLabel,
  splitModel,
  takesEffort,
  triggerLabel,
  validId,
  type AccountLike,
  type Entry,
  type ModelChoice,
  type ModelInfoLike
} from "./rules"

interface ModelPickerViewProps {
  value: ModelChoice
  onChange: (choice: ModelChoice) => void
  models: readonly ModelInfoLike[]
  accounts: readonly AccountLike[]
  /** Offers "Automatic" as the list's first row (the chat and Home's box; other pickers always pin a model). */
  automatic?: boolean
  /** Opens above the trigger (a chat's box at the bottom) or below it (Home's box near the top). */
  above?: boolean
  /** "Sign in / Set up" for a provider that is not set up: the caller opens its page in Settings. Without it the button stays off. */
  onSetUp?: (provider: string) => void
  /** Called when the float opens (and on Try again): the owner reads models and accounts again. */
  onOpen?: () => void
  /** The engine did not answer the models or the accounts: the float says so, with Try again. */
  failed?: boolean
}

const KIND_LABEL: Record<string, MessageKey> = { local: "model.local", agent: "model.agentCli" }

const NAMED_WINDOWS = ["five_hour", "seven_day", "seven_day_opus", "seven_day_sonnet", "seven_day_oauth_apps"] as const
function windowLabel(id: string): string {
  if ((NAMED_WINDOWS as readonly string[]).includes(id)) return t(`usage.windows.${id}` as "usage.windows.five_hour")
  return id.startsWith("model:") ? id.slice(6) : id
}

/** The provider's tile: a neutral round mark with its initial (provider logos are not in this app yet). */
function Mark({ provider, size = 20 }: { provider: string; size?: number }) {
  return (
    <span className="zr-model-mark" aria-hidden style={{ width: size, height: size }}>
      {providerLabel(provider).slice(0, 1).toUpperCase()}
    </span>
  )
}

export function ModelPickerView({ value, onChange, models, accounts, automatic = false, above = true, onSetUp, onOpen, failed = false }: ModelPickerViewProps) {
  const [open, setOpen] = useState(false)
  const [rail, setRail] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [custom, setCustom] = useState("")

  const list = useMemo(() => entries(accounts, models), [accounts, models])
  const current = entryOf(list, value)
  const picked = rail === null ? -1 : list.findIndex((e) => e.key === rail)
  const railIndex = picked !== -1 ? picked : (current ?? 0)
  const q = query.trim().toLowerCase()
  const searching = q !== ""
  const isAutomatic = automatic && !value.pinned

  // The popover restores focus to the trigger; a closed picker starts clean next time.
  const setOpenState = (next: boolean) => {
    setOpen(next)
    if (next) onOpen?.()
    else {
      setRail(null)
      setQuery("")
      setCustom("")
    }
  }
  const close = () => setOpenState(false)

  const choose = (choice: ModelChoice) => {
    onChange(choice)
    close()
  }
  const optionRow = (entry: Entry, model: string, note?: string) => {
    const id = `${entry.provider}/${model}`
    const selected = value.pinned && value.model === id && current !== undefined && list[current]?.key === entry.key
    return (
      <button key={`${entry.key}/${model}`} type="button" role="option" aria-selected={selected} className="zr-model-option" data-testid={`model-option-${entry.key}-${model}`} onClick={() => choose(pick(entry, model, value))}>
        <span className="zr-model-option-text">
          <span className="zr-model-option-name">{modelName(id, models)}</span>
          {(note ?? noteOf(id, models)) && <span className="zr-model-option-note">{note ?? noteOf(id, models)}</span>}
        </span>
        {selected && <Check size={14} aria-hidden />}
      </button>
    )
  }

  const entry = list[railIndex]
  const pane = () => {
    if (failed) {
      return (
        <div className="zr-model-setup" role="alert">
          <span>{t("common.loadFailed")}</span>
          <Button size="sm" onPress={() => onOpen?.()}>
            {t("common.retry")}
          </Button>
        </div>
      )
    }
    if (searching) {
      const rows = list.flatMap((e) => e.models.filter((m) => `${e.label} ${m}`.toLowerCase().includes(q)).map((m) => optionRow(e, m, e.label)))
      const typed = query.trim()
      return (
        <div role="listbox" aria-label={t("model.search")} className="zr-model-list">
          {rows}
          {validId(typed) && (
            <button type="button" role="option" aria-selected={false} className="zr-model-option" data-testid="model-custom" onClick={() => choose({ model: typed, accountId: null, effort: null, pinned: true })}>
              <span className="zr-model-option-text">
                <span className="zr-model-option-name">{typed}</span>
                <span className="zr-model-option-note">{t("model.customHint")}</span>
              </span>
            </button>
          )}
          {rows.length === 0 && !validId(typed) && <p className="zr-model-empty">{t("model.noMatch")}</p>}
        </div>
      )
    }
    if (!entry) return <div role="listbox" className="zr-model-list" aria-label={t("model.accounts")} />
    const kind = entry.kind === "subscription" ? (entry.account?.identity ?? t("model.subscription")) : t(KIND_LABEL[entry.kind] ?? "model.apiKey")
    const limited = entry.account?.limitedUntil != null
    const signedOut = entry.kind === "subscription"
    return (
      <div className="zr-model-pane">
        <div className="zr-model-pane-head">
          <Mark provider={entry.provider} size={16} />
          <strong>{entry.label}</strong>
          <span className="zr-model-muted">{kind}</span>
        </div>
        {!entry.available && !limited && (
          <div className="zr-model-setup">
            <span>{signedOut ? t("model.signedOut") : t("model.unavailable")}</span>
            <Button size="sm" isDisabled={!onSetUp} onPress={() => onSetUp?.(entry.provider)}>
              {signedOut ? t("model.signIn") : t("model.setUp")}
            </Button>
          </div>
        )}
        {entry.account && <Limits account={entry.account} />}
        <div role="listbox" aria-label={entry.label} className="zr-model-list">
          {entry.available || limited ? entry.models.map((m) => optionRow(entry, m)) : null}
        </div>
        {entry.available && entry.kind !== "subscription" && (
          <form
            className="zr-model-custom"
            onSubmit={(event) => {
              event.preventDefault()
              const id = custom.trim()
              if (id) choose(pick(entry, id, value))
            }}
          >
            <input className="zr-model-field" aria-label={t("model.customId")} placeholder={t("model.customId")} value={custom} onChange={(e) => setCustom(e.target.value)} />
            <Button size="sm" type="submit">
              {t("model.use")}
            </Button>
          </form>
        )}
      </div>
    )
  }

  const level = value.effort ?? "default"
  const triggerText = triggerLabel(value, automatic, accounts, models)
  return (
    <div className="zr-model-picker">
      <Popover
        isOpen={open}
        onOpenChange={setOpenState}
        label={t("model.choose")}
        placement={above ? "top end" : "bottom end"}
        className="zr-model-panel"
        trigger={
          <AriaButton className="zr-model-trigger" aria-label={`${t("model.choose")}: ${triggerText}`}>
            {!isAutomatic && <Mark provider={splitModel(value.model)[0]} size={16} />}
            <span className="zr-model-trigger-text">{triggerText}</span>
            <ChevronDown size={14} aria-hidden />
          </AriaButton>
        }
      >
          <div className="zr-model-body">
            <div role="tablist" aria-label={t("model.accounts")} aria-orientation="vertical" className="zr-model-rail">
              {list.map((e, i) => (
                <button
                  key={e.key}
                  type="button"
                  role="tab"
                  aria-selected={!searching && i === railIndex}
                  aria-label={e.label}
                  data-unavailable={!e.available || undefined}
                  className="zr-model-tab"
                  data-testid={`model-rail-${e.key}`}
                  onClick={() => {
                    setRail(e.key)
                    setQuery("")
                  }}
                >
                  <Mark provider={e.provider} />
                  {e.badge && <span className="zr-model-badge">{e.badge}</span>}
                </button>
              ))}
              <span className="zr-model-grow" />
              <Button size="sm" isDisabled={!onSetUp} aria-label={t("settings.providers")} onPress={() => onSetUp?.(entry?.provider ?? "")}>
                <Settings size={16} aria-hidden />
              </Button>
            </div>
            <div className="zr-model-main">
              <input className="zr-model-field" type="search" aria-label={t("model.search")} placeholder={t("model.search")} value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
              {automatic && (
                <button type="button" className="zr-model-option" role="option" aria-selected={isAutomatic} data-testid="model-auto" onClick={() => choose({ ...value, pinned: false })}>
                  <span className="zr-model-option-text">
                    <span className="zr-model-option-name">{t("model.automatic")}</span>
                    <span className="zr-model-option-note">{t("model.automaticHint")}</span>
                  </span>
                  {isAutomatic && <Check size={14} aria-hidden />}
                </button>
              )}
              {pane()}
            </div>
          </div>
          {takesEffort(value) && (
            <div className="zr-model-effort">
              <span className="zr-model-muted">{t("model.effort")}</span>
              <div role="radiogroup" aria-label={t("model.effort")} className="zr-model-segments">
                {EFFORTS.map((e) => (
                  <button key={e} type="button" role="radio" aria-checked={e === level} data-testid={`model-effort-${e}`} className="zr-model-segment" onClick={() => onChange({ ...value, effort: e === "default" ? null : e })}>
                    {t(`model.effortLevel.${e}`)}
                  </button>
                ))}
              </div>
            </div>
          )}
      </Popover>
    </div>
  )
}

/** The account's limit windows under its header: how much each has used. */
function Limits({ account }: { account: AccountLike }) {
  const windows = account.usage?.windows ?? []
  if (windows.length === 0) return null
  return (
    <ul className="zr-model-limits">
      {windows.map((w) => (
        <li key={w.id}>
          <span>{windowLabel(w.id)}</span>
          <meter min={0} max={100} value={Math.min(100, Math.round(w.usedPercent))} aria-label={windowLabel(w.id)} />
          <span className="zr-model-muted">{Math.round(w.usedPercent)}%</span>
        </li>
      ))}
    </ul>
  )
}

/** The picker with the engine's models and accounts, read when the float opens (the lists have no change event). */
export function ModelPicker(props: Omit<ModelPickerViewProps, "models" | "accounts" | "onOpen">) {
  const models = useResource(() => engine.composer.models())
  const accounts = useResource(() => engine.composer.accounts())
  const reload = () => {
    models.reload()
    accounts.reload()
  }
  return (
    <ModelPickerView
      {...props}
      failed={models.state.kind === "failed" || accounts.state.kind === "failed"}
      models={models.state.kind === "ready" ? models.state.data : []}
      accounts={models.state.kind === "ready" && accounts.state.kind === "ready" ? accounts.state.data : []}
      onOpen={reload}
    />
  )
}

export { defaultChoice, choiceOfAgent, type ModelChoice } from "./rules"
export { AccessPicker, type Access } from "./access"
