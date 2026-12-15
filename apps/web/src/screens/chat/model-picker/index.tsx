// The model picker (GPUI `model_picker.rs`, prototype "Choose model"): the composer's model as a quiet pill (the
// provider's mark, the model's name, the account when there are several). It opens a float with a rail of accounts and
// providers, the selected one's models (or a search across all of them), a field for any model id on API providers and,
// for engines that reason, the level as a segmented choice. Picking closes it. Where `automatic` is offered the list's
// first row is "Automatic": each agent answers with its own model (not pinned).
import { t, type MessageKey } from "@zorel/i18n"
import { Button, Popover, ProgressMeter, SearchField, StepSlider } from "@zorel/ui"
import { Button as AriaButton } from "react-aria-components"
import { Check, ChevronDown, Sliders } from "@zorel/icons"
import { useMemo, useState } from "react"
import { LogoTile } from "../../../components/logo-tile"
import { engine } from "../../../engine"
import { useResource } from "../../../state/resource"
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
  type EffortLevel,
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
  /** A surrounding form can expose effort as a field beside the model. */
  showEffort?: boolean
  /** Opens above the trigger (a chat's box at the bottom) or below it (Home's box near the top). */
  above?: boolean
  /** "Sign in / Set up" for a provider that is not set up: the caller opens its page in Settings. Without it the button stays off. */
  onSetUp?: (provider: string) => void
  /** Called when the float opens (and on Try again): the owner reads models and accounts again. */
  onOpen?: () => void
  /** The engine did not answer the models or the accounts: the float says so, with Try again. */
  failed?: boolean
}

const OPTION = "flex min-h-(--control-h) w-full flex-none cursor-default items-center justify-between gap-2 rounded-item bg-transparent px-2.5 py-1.5 text-left text-fg-secondary [font:inherit] hover:bg-hover hover:text-fg aria-selected:hover:bg-select"
const OPTION_TEXT = "flex min-w-0 flex-col gap-0.5 leading-[1.3]"
const NOTE = "text-small text-fg-muted"

const KIND_LABEL: Record<string, MessageKey> = { local: "model.local", agent: "model.agentCli" }

const NAMED_WINDOWS = ["five_hour", "seven_day", "seven_day_opus", "seven_day_sonnet", "seven_day_oauth_apps"] as const
function windowLabel(id: string): string {
  if ((NAMED_WINDOWS as readonly string[]).includes(id)) return t(`usage.windows.${id}` as "usage.windows.five_hour")
  return id.startsWith("model:") ? id.slice(6) : id
}

/** The provider's logo on its tile (components/logo-tile.tsx), its initial when no logo ships. */
function Mark({ provider, size = 20 }: { provider: string; size?: number }) {
  return <LogoTile kind="providers" name={providerLabel(provider)} ids={[provider]} className="inline-flex flex-none items-center justify-center rounded-full bg-bg-control-hover text-label font-semibold text-fg" style={{ width: size, height: size }} />
}

export function ModelPickerView({ value, onChange, models, accounts, automatic = false, showEffort = true, above = true, onSetUp, onOpen, failed = false }: ModelPickerViewProps) {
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
      <button key={`${entry.key}/${model}`} type="button" role="option" aria-selected={selected} className={OPTION} data-testid={`model-option-${entry.key}-${model}`} onClick={() => choose(pick(entry, model, value))}>
        <span className={OPTION_TEXT}>
          <span className="truncate">{modelName(id, models)}</span>
          {(note ?? noteOf(id, models)) && <span className={NOTE}>{note ?? noteOf(id, models)}</span>}
        </span>
        {selected && <Check size={16} aria-hidden />}
      </button>
    )
  }

  const entry = list[railIndex]
  const pane = () => {
    if (failed) {
      return (
        <div className="flex items-center gap-2 px-2.5 py-1 text-fg-muted" role="alert">
          <span className="flex-1">{t("common.loadFailed")}</span>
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
        <div role="listbox" aria-label={t("model.search")} className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
          {rows}
          {validId(typed) && (
            <button type="button" role="option" aria-selected={false} className={OPTION} data-testid="model-custom" onClick={() => choose({ model: typed, accountId: null, effort: null, pinned: true })}>
              <span className={OPTION_TEXT}>
                <span className="truncate">{typed}</span>
                <span className={NOTE}>{t("model.customHint")}</span>
              </span>
            </button>
          )}
          {rows.length === 0 && !validId(typed) && <p className="m-0 px-2.5 py-3 text-fg-muted">{t("model.noMatch")}</p>}
        </div>
      )
    }
    if (!entry) return <div role="listbox" className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto" aria-label={t("model.accounts")} />
    const kind = entry.kind === "subscription" ? (entry.account?.identity ?? t("model.subscription")) : t(KIND_LABEL[entry.kind] ?? "model.apiKey")
    const limited = entry.account?.limitedUntil != null
    const signedOut = entry.kind === "subscription"
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-1.5">
        <div className="flex min-w-0 items-center gap-2 px-2.5 pt-1">
          <Mark provider={entry.provider} size={16} />
          <strong>{entry.label}</strong>
          <span className={NOTE}>{kind}</span>
        </div>
        {!entry.available && !limited && (
          <div className="flex items-center gap-2 px-2.5 py-1 text-fg-muted">
            <span className="flex-1">{signedOut ? t("model.signedOut") : t("model.unavailable")}</span>
            <Button size="sm" isDisabled={!onSetUp} onPress={() => onSetUp?.(entry.provider)}>
              {signedOut ? t("model.signIn") : t("model.setUp")}
            </Button>
          </div>
        )}
        {entry.account && <Limits account={entry.account} />}
        <div role="listbox" aria-label={entry.label} className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
          {entry.available || limited ? entry.models.map((m) => optionRow(entry, m)) : null}
        </div>
        {entry.available && entry.kind !== "subscription" && (
          <form
            className="flex items-center gap-1.5"
            onSubmit={(event) => {
              event.preventDefault()
              const id = custom.trim()
              if (id) choose(pick(entry, id, value))
            }}
          >
            <input className="zr-input flex-1" aria-label={t("model.customId")} placeholder={t("model.customId")} value={custom} onChange={(e) => setCustom(e.target.value)} />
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
    <div className="relative inline-flex">
      <Popover
        isOpen={open}
        onOpenChange={setOpenState}
        label={t("model.choose")}
        placement={above ? "top end" : "bottom end"}
        className="flex w-[448px] max-w-[92vw] flex-col overflow-hidden rounded-menu! p-0! [&_.zr-popover-body]:gap-0 [&_.zr-popover-body]:p-0"
        trigger={
          <AriaButton className="zr-model-trigger group inline-flex h-(--control-h-sm) max-w-full cursor-default items-center gap-2 rounded-item border border-border bg-field px-3 text-small text-fg-secondary [font:inherit] transition-[background-color,border-color] duration-(--dur-fast) ease-out data-[hovered]:border-border-strong data-[hovered]:bg-hover aria-expanded:border-accent-line" aria-label={`${t("model.choose")}: ${triggerText}`}>
            {!isAutomatic && <Mark provider={splitModel(value.model)[0]} size={16} />}
            <span className="truncate">{triggerText}</span>
            <ChevronDown size={16} aria-hidden className="transition-transform duration-(--dur) ease-out group-aria-expanded:rotate-180" />
          </AriaButton>
        }
      >
          <div className="flex min-h-0 flex-[0_1_400px]">
            <div role="tablist" aria-label={t("model.accounts")} aria-orientation="vertical" className="flex w-15 flex-none flex-col items-center gap-1.5 overflow-y-auto border-r border-border py-2">
              {list.map((e, i) => (
                <button
                  key={e.key}
                  type="button"
                  role="tab"
                  aria-selected={!searching && i === railIndex}
                  aria-label={e.label}
                  data-unavailable={!e.available || undefined}
                  className="relative inline-flex size-(--control-h-lg) flex-none cursor-default items-center justify-center rounded-control bg-transparent text-fg-secondary hover:bg-bg-control-hover aria-selected:bg-select aria-selected:text-fg data-[unavailable]:opacity-45"
                  data-testid={`model-rail-${e.key}`}
                  onClick={() => {
                    setRail(e.key)
                    setQuery("")
                  }}
                >
                  <Mark provider={e.provider} />
                  {e.badge && <span className="absolute right-0.5 bottom-0.5 inline-flex size-4.5 items-center justify-center rounded-full border border-border-strong bg-raised text-label font-semibold">{e.badge}</span>}
                </button>
              ))}
              <span className="flex-1" />
              <Button size="sm" isDisabled={!onSetUp} aria-label={t("settings.providers")} onPress={() => onSetUp?.(entry?.provider ?? "")}>
                <Sliders size={16} aria-hidden />
              </Button>
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2 p-2">
              <SearchField fill label={t("model.search")} value={query} onChange={setQuery} autoFocus />
              {automatic && (
                <button type="button" className={OPTION} role="option" aria-selected={isAutomatic} data-testid="model-auto" onClick={() => choose({ ...value, pinned: false })}>
                  <span className={OPTION_TEXT}>
                    <span className="truncate">{t("model.automatic")}</span>
                    <span className={NOTE}>{t("model.automaticHint")}</span>
                  </span>
                  {isAutomatic && <Check size={16} aria-hidden />}
                </button>
              )}
              {pane()}
            </div>
          </div>
          {showEffort && takesEffort(value) && (
            <div className="flex flex-none items-center justify-between gap-3 border-t border-border px-3 py-2.5">
              <span className={NOTE}>{t("model.effort")}</span>
              <StepSlider
                label={t("model.effort")}
                options={EFFORTS.map((e) => ({ id: e, label: t(`model.effortLevel.${e}`) }))}
                value={level}
                onChange={(e) => onChange({ ...value, effort: e === "default" ? null : (e as EffortLevel) })}
              />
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
    <ul className="m-0 flex list-none flex-col gap-1.5 px-2.5 py-1">
      {windows.map((w) => (
        <li key={w.id} className="grid grid-cols-[1fr_96px_auto] items-center gap-2 text-small text-fg-secondary">
          <span>{windowLabel(w.id)}</span>
          <ProgressMeter kind="limit" used={w.usedPercent / 100} label={windowLabel(w.id)} />
          <span className={NOTE}>{Math.round(w.usedPercent)}%</span>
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
