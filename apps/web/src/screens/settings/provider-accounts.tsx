// Settings › Providers › a provider's subscriptions: its accounts (who, the usage window closest to its limit), Add
// account, Remove (asked first), and a sign-in that waits for a device code or a pasted code.
import { formatDuration, formatPercent, t } from "@zorel/i18n"
import { Button, ConfirmDialog, Field, IconButton, ProgressMeter } from "@zorel/ui"
import { Check, Copy, ExternalLink, Plus, X } from "lucide-react"
import { useState, type ReactNode } from "react"
import { LogoTile } from "../../components/logo-tile"
import { engine } from "../../engine.ts"
import { paceOf, toneOf, windowLabel } from "./labels.ts"
import { logFailure } from "./parts.tsx"
import { PROVIDERS, deviceCode, type LoginStart, type Provider, type ProviderState } from "./provider-data.ts"
import { isWebLink, shell } from "./shell.ts"
import type { Account } from "./types.ts"
import type { ProviderData } from "./use-provider-data.ts"

const ADD_PROVIDERS = new Set(["claude", "codex", "antigravity"])

export function ProviderMark({ provider, size = "md" }: { provider: Provider; size?: "md" | "lg" }) {
  // HACK: no provider logos in the shared UI yet: a tile with the provider's initial. Replace with the logo assets.
  return <LogoTile kind="providers" name={t(`providers.names.${provider.id}`)} ids={[provider.mark, provider.id]} className={`zr-mark zr-mark-${size}`} />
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
      console.error("providers: sign in", e)
      setError(t("accounts.busy"))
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
    <div className="zr-set-stack-tight">
      <div className="zr-set-title">
        <div>
          <div className="zr-set-sub">{t("settings.subscriptions")}</div>
          <div className="zr-set-hint">{t("accounts.intro")}</div>
        </div>
        <Button variant="secondary" size="sm" isDisabled={adding} onPress={() => setAdding(true)}>
          <Plus size={14} aria-hidden />
          {t("accounts.add")}
        </Button>
      </div>
      {adding && (
        <div className="zr-card zr-add-account">
          <Field label={t("accounts.name")} placeholder={t("accounts.namePlaceholder")} value={name} onChange={setName} autoFocus onKeyDown={(e) => e.key === "Enter" && void add()} />
          <div className="zr-set-control">
            <Button variant="ghost" size="sm" onPress={() => { setAdding(false); setName("") }}>{t("common.cancel")}</Button>
            <Button variant="primary" size="sm" isDisabled={name.trim() === ""} onPress={() => void add()}>{t("accounts.addAndSignIn")}</Button>
          </div>
        </div>
      )}
      {accounts.length > 0 && (
        <div className="zr-set-card">
          {accounts.map((a) => (
            <AccountRow key={a.id} account={a} provider={PROVIDERS.find((p) => p.account === a.provider)} start={waiting[a.id]} onSignIn={() => void signIn(a)} onRemove={() => setRemoving(a)} onCode={(code) => void sendCode(a.id, code)} />
          ))}
        </div>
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
    </div>
  )
}

function AccountRow({ account: a, provider, start, onSignIn, onRemove, onCode }: { account: Account; provider: Provider | undefined; start: LoginStart | undefined; onSignIn: () => void; onRemove: () => void; onCode: (code: string) => void }) {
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
    <div className="zr-account">
      <div className="zr-account-main">
        {provider && <ProviderMark provider={provider} />}
        <div className="zr-set-body">
          <div className="zr-account-name">
            <span className="zr-set-name">{a.label}</span>
            {a.isDefault && <span className="zr-pill">{t("accounts.default")}</span>}
          </div>
          <div className="zr-set-hint">{who}</div>
        </div>
        {meter && (
          <div className="zr-account-meter">
            <ProgressMeter kind="limit" used={meter.used / 100} label={windowLabel(worst!.id)} />
            <span className={meter.tone === "ok" ? "" : "zr-set-warn"}>{formatPercent(meter.used / 100)} · {meter.reset}</span>
          </div>
        )}
        <Button variant={a.loggedIn ? "ghost" : "primary"} size="sm" onPress={onSignIn}>{a.loggedIn ? t("providers.reconnect") : t("accounts.signIn")}</Button>
        {!a.isDefault && <IconButton icon={X} label={t("accounts.removeTitle", { name: a.label })} onPress={onRemove} />}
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
    <div className="zr-step">
      <span className="zr-step-n" aria-hidden>{n}</span>
      <div className="zr-step-body"><p>{text}</p>{controls}</div>
    </div>
  )
  return (
    <div className="zr-steps">
      {step(1, t("accounts.stepOpen"), start.url && isWebLink(start.url) ? (
        <Button variant="secondary" size="sm" onPress={() => shell.openExternal(start.url!).catch(logFailure("providers: open sign-in"))}><ExternalLink size={14} aria-hidden />{t("accounts.openLogin")}</Button>
      ) : null)}
      {device
        ? step(2, t("accounts.stepDevice"), (
            <div className="zr-set-control">
              <code className="zr-code">{device}</code>
              <Button variant="ghost" size="sm" onPress={() => copy(device)}>{copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}{copied ? t("common.copied") : t("common.copy")}</Button>
            </div>
          ))
        : step(2, t("accounts.stepPaste"), (
            <div className="zr-set-control">
              <Field label={t("accounts.codePlaceholder")} value={code} onChange={setCode} onKeyDown={(e) => e.key === "Enter" && code.trim() && onCode(code.trim())} />
              <Button variant="primary" size="sm" isDisabled={code.trim() === ""} onPress={() => onCode(code.trim())}>{t("accounts.connect")}</Button>
            </div>
          ))}
      {start.url === null && start.output && <pre className="zr-code-block" aria-label="sign-in">{start.output}</pre>}
    </div>
  )
}
