// The model picker (GPUI `model_picker.rs`, prototype "Choose model"): the composer's model as a quiet pill (the
// provider's mark, the model's name, the account when there are several). It opens a float with a rail of accounts and
// providers, the selected one's models (or a search across all of them), a field for any model id on API providers and,
// for engines that reason, the level as a segmented choice. Picking closes it. Where `automatic` is offered the list's
// first row is "Automatic": each agent answers with its own model (not pinned).
import { t, type MessageKey } from "@zorel/i18n"
import { Button, DANGER, Field, IconButton, Popover, ProgressMeter, SearchField, Segmented, animates, cx, usePhone } from "@zorel/ui"
import { Button as AriaButton } from "react-aria-components"
import { ArrowLeft, Check, ChevronDown, ChevronRight, Layers, Person, Sliders } from "@zorel/icons"
import { addTransitionType, startTransition, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { AnimateView } from "motion/react-animate-view"
import { LogoTile } from "../../../components/logo-tile"
import { engine } from "../../../engine"
import { time } from "../../usage/format"
import { useResource } from "../../../state/resource"
import {
  EFFORTS,
  entries,
  entryOf,
  modelName,
  noteOf,
  pick,
  providerLabel,
  providerTakesEffort,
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
  /** What the "Automatic" row says under it, where it does not mean "each agent's own model". */
  automaticHint?: string
  /** A surrounding form can expose effort as a field beside the model. */
  showEffort?: boolean
  /** Opens above the trigger (a chat's box at the bottom) or below it (Home's box near the top). */
  above?: boolean
  /** "Sign in / Set up" for a provider that is not set up: the caller opens its page in Settings. Without it the button stays off. */
  onSetUp?: (provider: string) => void
  /** Called when the float opens (and on Try again): the owner reads models and accounts again. */
  onOpen?: () => void
  /** Controlled by an owner that opens it from somewhere else (the phone's + menu). */
  isOpen?: boolean
  onOpenChange?: (open: boolean) => void
  /** The engine did not answer the models or the accounts: the float says so, with Try again. */
  failed?: boolean
}

const OPTION = "flex min-h-(--control-h) w-full flex-none cursor-default items-center justify-between gap-2 rounded-inset bg-transparent px-2.5 py-1.5 text-left text-fg-secondary [font:inherit] hover:bg-hover hover:text-fg aria-selected:hover:bg-select"
const OPTION_TEXT = "flex min-w-0 flex-col gap-0.5 leading-[1.3]"
// The two steps push one another (the View Transitions API through Motion): the next screen comes in from the right, the one it covers drifts left and fades; back is the reverse.
const PUSH = { duration: 0.32, ease: [0.22, 1, 0.36, 1] as const }
// The panel is a view-transition group that clips (styles.css); each screen is a group nested in it, so the panel resizes in motion and a screen sliding past its edge is cut there, not drawn over the page.
const SCREEN = { viewTransitionGroup: "nearest" } as CSSProperties
const CHOOSE_ENTER = { opacity: [0, 1], transform: ["translateX(-25%)", "none"], transition: PUSH }
const CHOOSE_EXIT = { opacity: 0, transform: "translateX(-25%)", transition: PUSH }
const CUSTOM_ENTER = { opacity: 1, transform: ["translateX(100%)", "none"], transition: PUSH }
const CUSTOM_EXIT = { opacity: 1, transform: "translateX(100%)", transition: PUSH }
const RAIL_TAB = "relative inline-flex size-(--control-h-lg) flex-none cursor-default items-center justify-center rounded-control bg-transparent text-fg-secondary [font:inherit] hover:bg-bg-control-hover aria-selected:bg-control-active aria-selected:text-fg data-[unavailable]:opacity-60"
const NOTE = "text-small text-fg-muted"
const NOTE_ONE = "min-w-0 truncate text-small text-fg-muted"
/** Arrow keys walk the search field and the model rows as one list: how far each moves. */
const STEP: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 }

/** The rail's keys: where focus goes from the current tab (index, count). */
const TAB_KEYS: Record<string, (at: number, count: number) => number> = {
  ArrowDown: (at, count) => (at + 1) % count,
  ArrowUp: (at, count) => (at - 1 + count) % count,
  Home: () => 0,
  End: (_, count) => count - 1
}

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

export function ModelPickerView({ value, onChange, models, accounts, automatic = false, automaticHint, showEffort = true, above = true, onSetUp, onOpen, failed = false, isOpen, onOpenChange }: ModelPickerViewProps) {
  const phone = usePhone() // no autofocus there: the keyboard would cover half the sheet
  const [own, setOwn] = useState(false)
  const open = isOpen ?? own
  const [tab, setTab] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [query, setQuery] = useState("")
  const [draftEffort, setDraftEffort] = useState(value.effort)
  const [custom, setCustom] = useState("")
  const bodyRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const list = useMemo(() => entries(accounts, models), [accounts, models])
  const current = entryOf(list, value)
  const q = query.trim().toLowerCase()
  const searching = q !== ""
  const isAutomatic = automatic && !value.pinned
  const choice = isAutomatic ? { ...value, effort: draftEffort } : value
  // The rail: each account and provider. It opens on the one that holds the current choice; a dot marks it while another is shown.
  const railKeys = list.map((e) => e.key)
  const currentKey = isAutomatic ? undefined : list[current ?? 0]?.key
  const activeKey = tab !== null && railKeys.includes(tab) ? tab : list[current ?? 0]?.key
  const entry = list.find((e) => e.key === activeKey)

  // The popover restores focus to the trigger; a closed picker starts clean next time.
  const setOpenState = (next: boolean) => {
    setOwn(next)
    onOpenChange?.(next)
    if (next) {
      setDraftEffort(value.effort)
      onOpen?.()
      const custom = !automatic || !isAutomatic // a pinned model opens on the selection
      setExpanded(custom)
    } else {
      setTab(null)
      setQuery("")
      setCustom("")
    }
  }
  const close = () => setOpenState(false)
  useEffect(() => {
    if (isOpen) setOpenState(true) // opened from outside: the same start as a press
  }, [isOpen])

  // Going to a screen is a view transition: the state change runs inside it, so the push is the browser's, driven by Motion.
  const go = (custom: boolean) => {
    if (!animates()) return setExpanded(custom)
    startTransition(() => {
      addTransitionType(custom ? "next" : "prev")
      setExpanded(custom)
    })
  }

  // On open the list starts at the model in use, not at the top.
  useEffect(() => {
    if (open) scrollRef.current?.querySelector("[aria-selected=true][role=option]")?.scrollIntoView?.({ block: "nearest" })
  }, [open])

  const choose = (choice: ModelChoice) => {
    onChange(choice)
    close()
  }
  const optionRow = (entry: Entry, model: string, note?: string) => {
    const id = `${entry.provider}/${model}`
    const selected = value.pinned && value.model === id && current !== undefined && list[current]?.key === entry.key
    const line = note ?? noteOf(id, models)
    return (
      <button key={`${entry.key}/${model}`} type="button" role="option" aria-selected={selected} className={OPTION} data-testid={`model-option-${entry.key}-${model}`} onClick={() => choose(pick(entry, model, choice))}>
        <span className={OPTION_TEXT}>
          <span className="truncate font-medium text-fg">{modelName(id, models)}</span>
          {line && <span className={NOTE}>{line}</span>}
        </span>
        {selected && <Check size={16} aria-hidden />}
      </button>
    )
  }

  // The chosen provider: who is signed in, what is left of the limits, then its models.
  const panel = () => {
    if (!entry) return null
    const limitedUntil = entry.account?.limitedUntil ?? null
    const limited = limitedUntil !== null
    const signedOut = entry.kind === "subscription"
    const [who, plan] = (entry.account?.identity ?? "").split(" · ")
    const kind = entry.kind === "subscription" ? undefined : t(KIND_LABEL[entry.kind] ?? "model.apiKey")
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2">
          <div className="flex min-w-0 items-center gap-2 px-2.5 text-small text-fg-secondary">
            {signedOut ? <Person size={16} aria-hidden className="flex-none text-fg-muted" /> : null}
            <span className="min-w-0 truncate" title={who || entry.label}>{who || (kind ? `${entry.label} · ${kind}` : entry.label)}</span>
            {plan && <span className="flex-none rounded-control border border-border px-1.5 text-label text-fg-muted">{plan}</span>}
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
          {limited && <p className="m-0 px-2.5 text-small text-warning">{t("failover.limitedUntil", { time: time(limitedUntil, Date.now()) })}</p>}
        </div>
        {(entry.available || limited) && (
          <div role="listbox" aria-label={entry.label} className="flex flex-col gap-0.5">
            {entry.models.map((m) => optionRow(entry, m))}
          </div>
        )}
        {entry.available && entry.kind !== "subscription" && (
          <form
            className="flex items-center gap-1.5 px-2.5"
            onSubmit={(event) => {
              event.preventDefault()
              const id = custom.trim()
              if (id) choose(pick(entry, id, choice))
            }}
          >
            <Field label={t("model.customId")} hideLabel size="sm" className="min-w-0 flex-1" placeholder={t("model.customId")} value={custom} onChange={setCustom} />
            <Button size="sm" type="submit">
              {t("model.use")}
            </Button>
          </form>
        )}
      </div>
    )
  }

  const results = () => {
    const rows = list.filter((e) => e.available || e.account?.limitedUntil != null).flatMap((e) => e.models.filter((m) => `${e.label} ${m}`.toLowerCase().includes(q)).map((m) => optionRow(e, m, e.label)))
    const typed = query.trim()
    return (
      <div role="listbox" aria-label={t("model.search")} className="flex flex-col gap-0.5">
        {rows}
        {validId(typed) && (
          <button type="button" role="option" aria-selected={false} className={OPTION} data-testid="model-custom" onClick={() => choose({ model: typed, accountId: null, effort: null, pinned: true })}>
            <span className={OPTION_TEXT}>
              <span className="truncate font-medium text-fg">{typed}</span>
              <span className={NOTE}>{t("model.customHint")}</span>
            </span>
          </button>
        )}
        {rows.length === 0 && !validId(typed) && <p className="m-0 px-2.5 py-3 text-fg-muted">{t("model.noMatch")}</p>}
      </div>
    )
  }

  // One icon on the rail; a dot marks the one that holds the current choice.
  const railTab = (key: string, label: string, icon: ReactNode, unavailable = false, badge: string | null = null) => {
    const selected = !searching && key === activeKey
    const stop = searching ? railKeys[0] : activeKey
    return (
      <button
        key={key}
        type="button"
        role="tab"
        aria-label={label}
        title={label}
        aria-selected={selected}
        tabIndex={key === stop ? 0 : -1}
        data-unavailable={unavailable || undefined}
        className={RAIL_TAB}
        data-testid={`model-rail-${key}`}
        onClick={() => {
          setTab(key)
          setCustom("")
        }}
      >
        {icon}
        {badge && <span className="absolute right-0.5 bottom-0.5 inline-flex size-4.5 items-center justify-center rounded-full border border-border-strong bg-raised text-label font-semibold">{badge}</span>}
        {key === currentKey && <span aria-hidden className="absolute top-1 right-1 size-1.5 rounded-full bg-accent" />}
      </button>
    )
  }

  const content = () => {
    if (failed) {
      return (
        <div className="flex items-center gap-2 px-2.5 py-2 text-fg-muted" role="alert">
          <span className="flex-1">{t("common.loadFailed")}</span>
          <Button size="sm" onPress={() => onOpen?.()}>
            {t("common.retry")}
          </Button>
        </div>
      )
    }
    if (searching) return results()
    return panel()
  }

  // Arrow keys: from the search field into the models and back, row by row.
  const walk = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = STEP[event.key]
    const root = bodyRef.current
    if (step === undefined || !root) return
    const stops = [...root.querySelectorAll<HTMLElement>("input[type=search], [role=option], [data-stop]")]
    const at = stops.indexOf(document.activeElement as HTMLElement)
    if (at === -1) return
    event.preventDefault()
    stops[Math.min(stops.length - 1, Math.max(0, at + step))]?.focus()
  }

  const level = choice.effort ?? "default"
  const effortControls = showEffort && (isAutomatic ? entry && providerTakesEffort(entry.provider) : takesEffort(value)) && (
    <div className="flex flex-none flex-col gap-2 border-t border-border px-3 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <span className="flex flex-none items-center gap-2 text-fg-secondary">
          <Sliders size={16} aria-hidden />
          {t("model.effort")}
        </span>
        <span className={cx(NOTE, "min-w-0 text-right")}>{t(`model.effortHint.${level}`)}</span>
      </div>
      <Segmented
        label={t("model.effort")}
        className="w-full [&_.zr-segment]:min-w-0 [&_.zr-segment]:flex-1 [&_.zr-segment]:justify-center [&_.zr-segment]:px-1"
        options={EFFORTS.map((e) => ({ id: e, label: t(`model.effortLevel.${e}`) }))}
        value={level}
        onChange={(e) => {
          const effort = e === "default" ? null : (e as EffortLevel)
          if (isAutomatic) setDraftEffort(effort)
          else onChange({ ...value, effort })
        }}
      />
    </div>
  )
  const triggerText = triggerLabel(value, automatic, accounts, models)
  return (
    <div className="relative inline-flex">
      <Popover
        isOpen={open}
        onOpenChange={setOpenState}
        label={t("model.choose")}
        placement={above ? "top end" : "bottom end"}
        className="flex w-110 max-w-[92vw] flex-col overflow-hidden [view-transition-name:model-picker] not-phone:rounded-menu! not-phone:p-0! [&_.zr-popover-body]:min-h-0 [&_.zr-popover-body]:gap-0 [&_.zr-popover-body]:p-0"
        trigger={
          <AriaButton className="zr-model-trigger group inline-flex h-(--control-h-sm) max-w-full cursor-default items-center gap-1.5 rounded-control border border-transparent bg-transparent px-2 text-small text-fg-secondary transition-colors data-[hovered]:bg-hover aria-expanded:bg-hover data-[focus-visible]:border-border-focus touch:h-11" aria-label={`${t("model.choose")}: ${triggerText}`}>
            {!isAutomatic && <Mark provider={splitModel(value.model)[0]} size={16} />}
            <span className="truncate">{triggerText}</span>
            <ChevronDown size={16} aria-hidden className="transition-transform duration-(--dur) ease-out group-aria-expanded:rotate-180" />
          </AriaButton>
        }
      >
        {/* biome-ignore lint/a11y/noStaticElementInteractions: the wrapper only handles arrow keys bubbling out of the rows and fields it holds. */}
        <div ref={bodyRef} className="flex min-h-0 flex-1 flex-col" onKeyDown={walk}>
          {automatic ? (
            <div className="relative flex min-h-0 flex-[0_1_auto] flex-col overflow-hidden">
              {expanded ? (
                <AnimateView key="custom" enter={CUSTOM_ENTER} exit={CUSTOM_EXIT}>
                  <div className="flex min-h-0 flex-1 flex-col" style={SCREEN}>
              <div className="flex flex-none items-center gap-1 border-b border-border p-2">
                {automatic && <IconButton icon={ArrowLeft} label={t("nav.back")} size="sm" onPress={() => go(false)} />}
                <SearchField
                  fill
                  size="sm"
                  label={t("model.search")}
                  value={query}
                  onChange={setQuery}
                  autoFocus={!phone}
                />
              </div>
                <div className="flex min-h-0 max-h-[460px] flex-1">
              <div className="flex w-14 flex-none flex-col items-center gap-1 border-r border-border py-2">
                <div
                  role="tablist"
                  aria-label={t("model.accounts")}
                  aria-orientation="vertical"
                  className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  onKeyDown={(event) => {
                    const move = TAB_KEYS[event.key]
                    if (!move) return
                    event.preventDefault()
                    const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")]
                    const next = tabs[move(Math.max(0, tabs.indexOf(document.activeElement as HTMLElement)), tabs.length)]
                    next?.focus()
                    next?.click()
                  }}
                >
                  {list.map((e) => railTab(e.key, e.label, <Mark provider={e.provider} />, !e.available, e.badge))}
                </div>
                {onSetUp && (
                  <AriaButton aria-label={t("settings.providers")} className={RAIL_TAB} onPress={() => onSetUp(entry?.provider ?? "")}>
                    <Sliders size={16} aria-hidden />
                  </AriaButton>
                )}
              </div>
              <div ref={scrollRef} className="flex min-h-32 min-w-0 flex-1 flex-col gap-2 overflow-y-auto px-1.5 pt-1.5 pb-2.5">
                {content()}
              </div>
                </div>
              {effortControls}
                  </div>
                </AnimateView>
              ) : (
                <AnimateView key="choose" enter={CHOOSE_ENTER} exit={CHOOSE_EXIT}>
                  <div className="flex-none" style={SCREEN}>
            <div className="flex flex-col gap-1 p-1.5" role="listbox" aria-label={t("model.choose")}>
              <button type="button" role="option" aria-selected={isAutomatic} className={cx(OPTION, "justify-start gap-3")} data-testid="model-auto" onClick={() => choose({ ...value, pinned: false })}>
                <span className="inline-flex size-8 flex-none items-center justify-center rounded-item bg-control text-fg-secondary">
                  <Layers size={16} aria-hidden />
                </span>
                <span className={cx(OPTION_TEXT, "flex-1")}>
                  <span className="truncate font-medium text-fg">{t("model.automatic")}</span>
                  <span className={NOTE}>{automaticHint ?? t("model.automaticHint")}</span>
                </span>
                {isAutomatic && <Check size={16} aria-hidden />}
              </button>
              <button type="button" role="option" aria-selected={!isAutomatic} className={cx(OPTION, "justify-start gap-3")} data-testid="model-custom" onClick={() => go(true)}>
                <span className="inline-flex size-8 flex-none items-center justify-center rounded-item bg-control text-fg-secondary">
                  <Sliders size={16} aria-hidden />
                </span>
                <span className={cx(OPTION_TEXT, "flex-1")}>
                  <span className="truncate font-medium text-fg">{t("model.customMode")}</span>
                  <span className={NOTE}>{isAutomatic ? t("model.customModeHint") : triggerText}</span>
                </span>
                {!isAutomatic && <Check size={16} aria-hidden />}
                <ChevronRight size={16} aria-hidden className="flex-none text-fg-muted" />
              </button>
            </div>
                  </div>
                </AnimateView>
              )}
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex flex-none items-center gap-1 border-b border-border p-2">
                {automatic && <IconButton icon={ArrowLeft} label={t("nav.back")} size="sm" onPress={() => go(false)} />}
                <SearchField
                  fill
                  size="sm"
                  label={t("model.search")}
                  value={query}
                  onChange={setQuery}
                  autoFocus={!phone}
                />
              </div>
                <div className="flex min-h-0 max-h-[460px] flex-1">
              <div className="flex w-14 flex-none flex-col items-center gap-1 border-r border-border py-2">
                <div
                  role="tablist"
                  aria-label={t("model.accounts")}
                  aria-orientation="vertical"
                  className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  onKeyDown={(event) => {
                    const move = TAB_KEYS[event.key]
                    if (!move) return
                    event.preventDefault()
                    const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")]
                    const next = tabs[move(Math.max(0, tabs.indexOf(document.activeElement as HTMLElement)), tabs.length)]
                    next?.focus()
                    next?.click()
                  }}
                >
                  {list.map((e) => railTab(e.key, e.label, <Mark provider={e.provider} />, !e.available, e.badge))}
                </div>
                {onSetUp && (
                  <AriaButton aria-label={t("settings.providers")} className={RAIL_TAB} onPress={() => onSetUp(entry?.provider ?? "")}>
                    <Sliders size={16} aria-hidden />
                  </AriaButton>
                )}
              </div>
              <div ref={scrollRef} className="flex min-h-32 min-w-0 flex-1 flex-col gap-2 overflow-y-auto px-1.5 pt-1.5 pb-2.5">
                {content()}
              </div>
                </div>
              {effortControls}
            </div>
          )}
        </div>
      </Popover>
    </div>
  )
}

/** The account's limit windows, two to a row: what each has used; a nearly used one says when it resets. */
function Limits({ account }: { account: AccountLike }) {
  const windows = account.usage?.windows ?? []
  if (windows.length === 0) return null
  const now = Date.now()
  return (
    <ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-2.5 px-2.5">
      {windows.map((w) => (
        <li key={w.id} className="flex min-w-0 flex-col gap-1">
          <div className="flex items-baseline justify-between gap-2 text-small">
            <span className="min-w-0 truncate text-fg-secondary">
              {windowLabel(w.id)}
              {w.usedPercent >= DANGER * 100 && w.resetsAt != null && <span className="text-fg-muted">{` · ${t("usage.resets", { time: time(w.resetsAt, now) })}`}</span>}
            </span>
            <span className="flex-none text-fg-muted tabular-nums">{Math.round(w.usedPercent)}%</span>
          </div>
          <ProgressMeter kind="limit" used={w.usedPercent / 100} label={windowLabel(w.id)} />
        </li>
      ))}
    </ul>
  )
}

/** The picker with the engine's models and accounts, read when the float opens (the lists have no change event). `accept` narrows the models a screen can use. */
export function ModelPicker({ accept, ...props }: Omit<ModelPickerViewProps, "models" | "accounts" | "onOpen"> & { accept?: (model: ModelPickerViewProps["models"][number]) => boolean }) {
  const models = useResource(() => engine.composer.models())
  const accounts = useResource(() => engine.composer.accounts())
  const reload = () => {
    models.reload()
    accounts.reload()
  }
  const ready = models.state.kind === "ready" ? models.state.data : []
  return (
    <ModelPickerView
      {...props}
      failed={models.state.kind === "failed" || accounts.state.kind === "failed"}
      models={accept ? ready.filter(accept) : ready}
      accounts={models.state.kind === "ready" && accounts.state.kind === "ready" ? accounts.state.data : []}
      onOpen={reload}
    />
  )
}

export { defaultChoice, choiceOfAgent, type ModelChoice } from "./rules"
export { AccessPicker, type Access } from "./access"
