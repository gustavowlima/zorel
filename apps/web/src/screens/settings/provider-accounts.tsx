// Settings › Providers › a provider's subscriptions: its accounts (who, how much of each limit is used), Add
// account and Remove (asked first). The sign-in itself is its own window (sign-in.tsx).
import { formatAge, formatPercent, t } from "@zorel/i18n"
import { Button, ConfirmDialog, Dialog, DialogActions, DialogForm, Field, IconButton, Pill, ProgressMeter, SettingsGroup, cx } from "@zorel/ui"
import { Close, Plus } from "@zorel/icons"
import { Fragment, useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { LogoTile } from "../../components/logo-tile"
import { engine } from "../../engine"
import { time } from "../usage/format"
import { paceOf, toneOf, windowLabel } from "./labels"
import { Hint, logFailure } from "./parts"
import type { Provider, ProviderState } from "./provider-data"
import { SignIn } from "./sign-in"
import { m } from "./sign-in-messages"
import type { Account } from "./types"
import type { ProviderData } from "./use-provider-data"

const INK = { ok: undefined, warning: "text-warning", critical: "text-danger" } as const

/** The tile is 36px in the settings column; the large mark (a provider's own page) only sets a larger letter. */
const MARK_SIZE = { md: "", lg: "text-lead" } as const

export function ProviderMark({ provider, size = "md" }: { provider: Provider; size?: "md" | "lg" }) {
  // HACK: no provider logos in the shared UI yet: a tile with the provider's initial. Replace with the logo assets.
  return <LogoTile kind="providers" name={t(`providers.names.${provider.id}`)} ids={[provider.mark, provider.id]} className={cx("inline-flex size-9 flex-none items-center justify-center rounded-item bg-control font-semibold text-fg", MARK_SIZE[size])} />
}

/** The window over the page: naming a new account, then (or at once, for one listed) signing it in. */
type Flow = { step: "name" } | { step: "signIn"; account: Account }

export function Subscriptions({ provider, name, state, data, setError }: { provider: "claude" | "codex" | "antigravity"; name: string; state: ProviderState; data: ProviderData; setError: (m: string | null) => void }) {
  const [flow, setFlow] = useState<Flow | null>(null)
  const [removing, setRemoving] = useState<Account | null>(null)
  const accounts = [...state.accounts].sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
  const close = () => setFlow(null)

  const remove = async (account: Account) => {
    setRemoving(null)
    try {
      await engine.settings.removeAccount(account.id)
    } catch (e) {
      console.error("providers: remove account", e)
      setError(t("accounts.removeFailed"))
    }
    data.accounts.reload()
  }

  return (
    <>
      <SettingsGroup title={t(accounts.length > 1 ? "settings.subscriptions" : "providers.subscriptions")}
        className="[&>.zr-set-card:empty]:hidden"
        action={<Button variant="secondary" size="sm" onPress={() => setFlow({ step: "name" })}>
          <Plus size={16} aria-hidden />
          {t("accounts.add")}
        </Button>}>
        {accounts.map((a) => (
          <AccountRow key={a.id} account={a} onRead={data.accounts.reload} onSignIn={() => (setError(null), setFlow({ step: "signIn", account: a }))} onRemove={() => setRemoving(a)} />
        ))}
      </SettingsGroup>
      {flow && (
        <Dialog title={flow.step === "name" ? m("addTitle", { name }) : m("title", { name })} isOpen onClose={close} closeLabel={flow.step === "signIn" ? t("common.close") : undefined}>
          {flow.step === "name"
            ? <NameAccount provider={provider} name={name} onCancel={close} onAdded={(account) => (setFlow({ step: "signIn", account }), data.accounts.reload())} />
            : <SignIn account={accounts.find((a) => a.id === flow.account.id) ?? flow.account} onChanged={data.accounts.reload} onClose={close} />}
        </Dialog>
      )}
      <ConfirmDialog
        isOpen={removing !== null}
        title={t("accounts.removeTitle", { name: removing?.label ?? "" })}
        body={t("accounts.removeBody")}
        action={t("common.remove")}
        cancel={t("common.cancel")}
        onCancel={() => setRemoving(null)}
        onConfirm={() => removing && void remove(removing)}
      />
    </>
  )
}

function NameAccount({ provider, name, onCancel, onAdded }: { provider: "claude" | "codex" | "antigravity"; name: string; onCancel: () => void; onAdded: (account: Account) => void }) {
  const [label, setLabel] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const add = async () => {
    if (label.trim() === "" || busy) return
    setBusy(true)
    try {
      onAdded(await engine.settings.addAccount(provider, label.trim()))
    } catch (e) {
      console.error("providers: add account", e)
      setError(t("accounts.addFailed"))
      setBusy(false)
    }
  }
  return (
    <DialogForm onSubmit={(e) => { e.preventDefault(); void add() }}>
      <Field label={t("accounts.name")} placeholder={m("nameExample", { name })} value={label} onChange={(next) => { setLabel(next); setError(undefined) }} error={error} autoFocus />
      <Hint>{t("accounts.intro")}</Hint>
      <DialogActions>
        <Button onPress={onCancel}>{t("common.cancel")}</Button>
        <Button type="submit" variant="primary" isDisabled={label.trim() === "" || busy}>{t("accounts.addAndSignIn")}</Button>
      </DialogActions>
    </DialogForm>
  )
}

function AccountRow({ account: a, onRead, onSignIn, onRemove }: { account: Account; onRead: () => void; onSignIn: () => void; onRemove: () => void }) {
  // The first line that holds says where the sign-in stands.
  const status = ([[a.loggingIn, t("accounts.signingIn")], [a.loggedIn, a.identity ?? t("accounts.signedIn")], [true, t("accounts.signedOut")]] as const)
  const who = status.find(([holds]) => holds)![1]

  return (
    <div className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 grow basis-52 flex-col gap-0.5 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{a.label}</span>
            {a.isDefault && <Pill>{t("accounts.default")}</Pill>}
          </div>
          <Hint>{who}</Hint>
        </div>
        <Button variant={a.loggingIn ? "secondary" : a.loggedIn ? "ghost" : "primary"} size="sm" onPress={onSignIn}>{a.loggingIn ? m("resume") : a.loggedIn ? t("providers.reconnect") : t("accounts.signIn")}</Button>
        {!a.isDefault && <IconButton icon={Close} label={t("accounts.removeTitle", { name: a.label })} onPress={onRemove} />}
      </div>
      {a.loggedIn && !a.loggingIn && <Limits account={a} onRead={onRead} />}
    </div>
  )
}

/** What the subscription has used: each window's bar, percent and when it renews. Read when shown (the engine keeps a reading for four minutes). */
function Limits({ account: a, onRead }: { account: Account; onRead: () => void }) {
  const [reading, setReading] = useState(true)
  const navigate = useNavigate()
  const read = useRef(onRead)
  read.current = onRead
  useEffect(() => {
    let here = true
    engine.usage.readLimits(a.id).then(() => here && read.current(), logFailure("providers: limits")).finally(() => here && setReading(false))
    return () => {
      here = false
    }
  }, [a.id])
  const now = Date.now()
  const windows = a.usage?.windows ?? []
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3 text-small text-fg-muted" data-testid={`limits-${a.id}`}>
      {a.limitedUntil !== null && <span className="text-warning">{t("failover.limitedUntil", { time: time(a.limitedUntil, now) })}</span>}
      {windows.length > 0 && (
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-4 gap-y-2">
          {windows.map((w) => {
            const pace = paceOf(w.id, w.usedPercent, w.resetsAt, now)
            return (
              <Fragment key={w.id}>
                <span className="text-fg">{windowLabel(w.id)}</span>
                <ProgressMeter kind="limit" used={pace.used} crosses={pace.runsOutAt !== null} label={`${windowLabel(w.id)} ${formatPercent(pace.used)}`} />
                <span className={cx("text-right tabular-nums", INK[toneOf(pace)])}>{formatPercent(pace.used)}</span>
                <span>{w.resetsAt !== null && t("usage.resets", { time: time(w.resetsAt, now) })}</span>
              </Fragment>
            )
          })}
        </div>
      )}
      <div className="flex min-h-7.5 items-center justify-between gap-3">
        <span role="status">{reading && windows.length === 0 ? m("readingLimits") : a.usage ? t("usage.readAgo", { age: formatAge(a.usage.readAt, now) }) : t("usage.noReading")}</span>
        <Button variant="ghost" size="sm" className="-mr-3" onPress={() => navigate("/usage")}>{m("seeUsage")}</Button>
      </div>
    </div>
  )
}
