// Settings › Providers › a provider's subscriptions: its accounts (who, the usage window closest to its limit), Add
// account, Remove (asked first), and a sign-in that waits for a device code or a pasted code.
import { formatDuration, formatPercent, t } from "@zorel/i18n"
import { Button, ConfirmDialog, Field, IconButton, Pill, ProgressMeter, SettingsGroup, cx } from "@zorel/ui"
import { Check, Copy, ExternalLink, Plus, Close } from "@zorel/icons"
import { useState, type ReactNode } from "react"
import { LogoTile } from "../../components/logo-tile"
import { errorBody } from "../../state/error-body"
import { engine } from "../../engine"
import { paceOf, toneOf, windowLabel } from "./labels"
import { Hint, MONO, logFailure } from "./parts"
import { deviceCode, type LoginStart, type Provider, type ProviderState } from "./provider-data"
import { isWebLink, shell } from "./shell"
import type { Account } from "./types"
import type { ProviderData } from "./use-provider-data"

const INK = { ok: undefined, warning: "text-warning", critical: "text-danger" } as const

/** The tile is 36px in the settings column; the large mark (a provider's own page) only sets a larger letter. */
const MARK_SIZE = { md: "", lg: "text-lead" } as const

const ADD_PROVIDERS = new Set(["claude", "codex", "antigravity"])

export function ProviderMark({ provider, size = "md" }: { provider: Provider; size?: "md" | "lg" }) {
  // HACK: no provider logos in the shared UI yet: a tile with the provider's initial. Replace with the logo assets.
  return <LogoTile kind="providers" name={t(`providers.names.${provider.id}`)} ids={[provider.mark, provider.id]} className={cx("inline-flex size-9 flex-none items-center justify-center rounded-item bg-control font-semibold text-fg", MARK_SIZE[size])} />
}

export function Subscriptions({ provider, state, data, setError }: { provider: "claude" | "codex" | "antigravity"; state: ProviderState; data: ProviderData; setError: (m: string | null) => void }) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState("")
  const [waiting, setWaiting] = useState<Record<string, LoginStart>>({})
  const [removing, setRemoving] = useState<Account | null>(null)
  const accounts = [...state.accounts].sort((a, b) => Number(b.isDefault) - Number(a.isDefault))

  const signIn = async (account: Pick<Account, "id">) => {
    setError(null)
    try {
      const started = await engine.settings.signIn(account.id)
      const start: LoginStart = { url: started.url, output: started.output ?? null }
      if (start.url && isWebLink(start.url)) shell.openExternal(start.url).catch(logFailure("providers: open sign-in"))
      // A server-side login waits for the person: a device code to type on the page, or a code to paste back. A local one only opens the browser.
      if (start.output !== null || start.url === null) setWaiting((w) => ({ ...w, [account.id]: start }))
    } catch (e) {
      const body = errorBody(e)
      if (body?._tag === "AccountLoginFailed" && body.reason === "busy") setError(t("accounts.busy"))
      else if (body?._tag === "AccountLoginFailed" && body.reason === "cli_unavailable") setError(t("accounts.loginCliUnavailable"))
      else if (body?._tag === "NotFound" || (e instanceof Error && /^404\b/.test(e.message))) setError(t("accounts.loginNotFound"))
      else setError(t("accounts.loginFailed"))
    }
    data.accounts.reload()
  }
  const sendCode = async (id: string, code: string) => {
    try {
      await engine.settings.sendLoginCode(id, code)
    } catch (e) {
      console.error("providers: login code", e)
      setError(t("accounts.codeFailed"))
    }
    setWaiting(({ [id]: _gone, ...rest }) => rest)
    data.accounts.reload()
  }
  const add = async () => {
    const label = name.trim()
    if (label === "" || !ADD_PROVIDERS.has(provider)) return
    try {
      const account = await engine.settings.addAccount(provider, label)
      setAdding(false)
      setName("")
      await signIn(account)
    } catch (e) {
      console.error("providers: add account", e)
      setError(t("accounts.addFailed"))
    }
    data.accounts.reload()
  }
  const remove = async (account: Account) => {
    setRemoving(null)
    setWaiting(({ [account.id]: _gone, ...rest }) => rest)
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
        action={!adding && <Button variant="secondary" size="sm" onPress={() => setAdding(true)}>
          <Plus size={16} aria-hidden />
          {t("accounts.add")}
        </Button>}>
        {adding && (
          <div className="flex flex-col gap-3 py-3">
            <Hint>{t("accounts.intro")}</Hint>
            <Field label={t("accounts.name")} placeholder={t("accounts.namePlaceholder")} value={name} onChange={setName} autoFocus onKeyDown={(e) => e.key === "Enter" && void add()} />
            <div className="flex flex-none items-center gap-2">
              <Button variant="ghost" size="sm" onPress={() => { setAdding(false); setName("") }}>{t("common.cancel")}</Button>
              <Button variant="primary" size="sm" isDisabled={name.trim() === ""} onPress={() => void add()}>{t("accounts.addAndSignIn")}</Button>
            </div>
          </div>
        )}
        {accounts.map((a) => (
          <AccountRow key={a.id} account={a} start={waiting[a.id]} onSignIn={() => void signIn(a)} onRemove={() => setRemoving(a)} onCode={(code) => void sendCode(a.id, code)} />
        ))}
      </SettingsGroup>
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

function AccountRow({ account: a, start, onSignIn, onRemove, onCode }: { account: Account; start: LoginStart | undefined; onSignIn: () => void; onRemove: () => void; onCode: (code: string) => void }) {
  // The first line that holds says where the sign-in stands.
  const status = ([[start !== undefined, t("accounts.waitingCode")], [a.loggingIn, t("accounts.signingIn")], [a.loggedIn, a.identity ?? t("accounts.signedIn")], [true, t("accounts.signedOut")]] as const)
  const who = status.find(([holds]) => holds)![1]
  const now = Date.now()
  // The window closest to its limit.
  const worst = a.usage?.windows.reduce<(typeof a.usage.windows)[number] | null>((m, w) => (m === null || w.usedPercent > m.usedPercent ? w : m), null) ?? null
  const meter = worst && (() => {
    const tone = toneOf(paceOf(worst.id, worst.usedPercent, worst.resetsAt, now))
    return { used: worst.usedPercent, tone, reset: worst.resetsAt !== null ? formatDuration(Math.max(0, worst.resetsAt - now)) : windowLabel(worst.id) }
  })()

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
        {meter && (
          <div className="flex w-45 flex-none flex-col gap-1 text-small text-fg-muted">
            <ProgressMeter kind="limit" used={meter.used / 100} label={windowLabel(worst!.id)} />
            <span className={INK[meter.tone]}>{formatPercent(meter.used / 100)} · {meter.reset}</span>
          </div>
        )}
        <Button variant={a.loggedIn ? "ghost" : "primary"} size="sm" onPress={onSignIn}>{a.loggedIn ? t("providers.reconnect") : t("accounts.signIn")}</Button>
        {!a.isDefault && <IconButton icon={Close} label={t("accounts.removeTitle", { name: a.label })} onPress={onRemove} />}
      </div>
      {start && <SignInSteps start={start} onCode={onCode} />}
    </div>
  )
}

/** A sign-in that waits, as the CLI printed it: open the page; then type the device code shown (with Copy), or paste the code the page shows. A CLI that printed no link shows its own text instead. */
function SignInSteps({ start, onCode }: { start: LoginStart; onCode: (code: string) => void }) {
  const [copied, setCopied] = useState(false)
  const [code, setCode] = useState("")
  const device = start.output ? deviceCode(start.output) : null
  const copy = (text: string) => {
    navigator.clipboard.writeText(text).then(() => setCopied(true)).catch(logFailure("providers: copy code"))
  }
  const step = (n: number, text: string, controls: ReactNode) => (
    <div className="flex gap-3">
      <span className="inline-flex size-6 flex-none items-center justify-center rounded-full bg-control text-small" aria-hidden>{n}</span>
      <div className="flex flex-col items-start gap-2"><p className="m-0">{text}</p>{controls}</div>
    </div>
  )
  return (
    <div className="flex flex-col gap-4 pt-1">
      {step(1, t("accounts.stepOpen"), start.url && isWebLink(start.url) ? (
        <Button variant="secondary" size="sm" onPress={() => shell.openExternal(start.url!).catch(logFailure("providers: open sign-in"))}><ExternalLink size={16} aria-hidden />{t("accounts.openLogin")}</Button>
      ) : null)}
      {device
        ? step(2, t("accounts.stepDevice"), (
            <div className="flex flex-none items-center gap-2">
              <code className={cx("rounded-control bg-control px-2.5 py-1", MONO)}>{device}</code>
              <Button variant="ghost" size="sm" onPress={() => copy(device)}>{copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}{copied ? t("common.copied") : t("common.copy")}</Button>
            </div>
          ))
        : step(2, t("accounts.stepPaste"), (
            <div className="flex flex-none items-center gap-2">
              <Field label={t("accounts.codePlaceholder")} value={code} onChange={setCode} onKeyDown={(e) => e.key === "Enter" && code.trim() && onCode(code.trim())} />
              <Button variant="primary" size="sm" isDisabled={code.trim() === ""} onPress={() => onCode(code.trim())}>{t("accounts.connect")}</Button>
            </div>
          ))}
      {start.url === null && start.output && <pre className={cx("m-0 rounded-block bg-code p-3 text-small whitespace-pre-wrap", MONO)}>{start.output}</pre>}
    </div>
  )
}
