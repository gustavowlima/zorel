// Settings › Providers (GPUI providers.rs and providers/list.rs): the signed-in subscriptions in the order Zorel uses
// them, the other providers as cards, the API keys of the vendors that also have a subscription, then the agent CLI; each
// opens its page: sign-in steps as the CLI printed them, Add account, Remove (asked first), the API key (kept in the
// system keychain by the engine), the CLI's version, whether a local server answers, and the models it offers.
// Zorel never reads a CLI's login: the engine only reports who is signed in.
import { formatDuration, formatPercent, t } from "@zorel/i18n"
import { Button, ConfirmDialog, Field, IconButton, ProgressMeter, Note, SettingRow, SettingsGroup } from "@zorel/ui"
import { Check, ChevronLeft, Copy, ExternalLink, Plus, X } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { useNavigate, useParams } from "react-router"
import { engine } from "../../engine.ts"
import { useResource, type Resource } from "../../state/resource.ts"
import { CliSection, cliUpdate, type CliModel } from "./cli.tsx"
import { paceOf, providerLabel, toneOf, windowLabel } from "./labels.ts"
import { Failed, Loading } from "../../components/loaded"
import { logFailure } from "./parts.tsx"
import { PROVIDERS, deviceCode, hasSubscriptionAndKey, isConnected, providerPage, stateOf, summary, type LoginStart, type Provider, type ProviderState } from "./provider-data.ts"
import { isWebLink, shell } from "./shell.ts"
import type { Account, CliState } from "./types.ts"

const ADD_PROVIDERS = new Set(["claude", "codex", "antigravity"])
/** While a sign-in is open the accounts are read again this often, until none is: the browser finishes it and the row turns signed in by itself. */
const POLL_MS = 2_000

function ProviderMark({ provider, size = "md" }: { provider: Provider; size?: "md" | "lg" }) {
  // HACK: no provider logos in the shared UI yet: a tile with the provider's initial. Replace with the logo assets.
  return <span className={`zr-mark zr-mark-${size}`} aria-hidden>{t(`providers.names.${provider.id}`).slice(0, 1)}</span>
}

/** Everything the list and the pages read: accounts (polled during a sign-in), keys, CLIs, models and the agents. */
function useProviderData() {
  const accounts = useResource(() => engine.settings.accounts(), [])
  const keys = useResource(() => engine.settings.keys(), [])
  const models = useResource(() => engine.settings.models(), [])
  const agents = useResource(() => engine.agents.list(), ["agents"])
  const [clis, setClis] = useState<readonly CliState[] | null>(null)
  const [clisFailed, setClisFailed] = useState(false)

  const loadClis = useCallback(() => {
    setClisFailed(false)
    engine.settings.clis().then(setClis).catch((e) => {
      console.error("providers: clis", e)
      setClisFailed(true)
    })
  }, [])
  useEffect(loadClis, [loadClis])

  const signingIn = accounts.state.kind === "ready" && accounts.state.data.some((a) => a.loggingIn)
  const reloadAccounts = accounts.reload
  useEffect(() => {
    if (!signingIn) return
    const timer = setInterval(reloadAccounts, POLL_MS)
    return () => clearInterval(timer)
  }, [signingIn, reloadAccounts])

  const reloadAll = () => {
    accounts.reload()
    keys.reload()
    models.reload()
    loadClis()
  }
  const cli: CliModel = { clis, failed: clisFailed, reload: loadClis, setClis }
  return { accounts, keys, models, agents, cli, reloadAll }
}
type Data = ReturnType<typeof useProviderData>

const dataOf = <T,>(r: Resource<T>): T | null => (r.kind === "ready" ? r.data : null)

export default function Providers() {
  const provider = useParams()["*"]?.split("/")[0] || null
  const data = useProviderData()
  const page = provider ? providerPage(provider) : null
  const found = page ? PROVIDERS.find((p) => p.id === page) : undefined
  return found ? <ProviderPage provider={found} data={data} /> : <ProviderList data={data} />
}

const statesOf = (data: Data) =>
  PROVIDERS.map((p) => ({ provider: p, state: stateOf(p, dataOf(data.accounts.state) ?? [], dataOf(data.keys.state), dataOf(data.models.state) ?? []) }))

function ProviderList({ data }: { data: Data }) {
  const navigate = useNavigate()
  const open = (id: string) => navigate(`/settings/providers/${id}`)
  if (data.accounts.state.kind === "loading") return <Loading />
  if (data.accounts.state.kind === "failed") return <Failed detail={data.accounts.state.message} onRetry={data.reloadAll} text={t("providers.loadFailed")} />
  const agents = dataOf(data.agents.state) ?? []
  const states = statesOf(data)
  const signed = (p: Provider, s: ProviderState) => hasSubscriptionAndKey(p) && s.accounts.some((a) => a.loggedIn)
  const subscriptions = states.filter(({ provider }) => hasSubscriptionAndKey(provider))
  const cards = states.filter(({ provider, state }) => !signed(provider, state))
  const keysFailed = data.keys.state.kind === "failed"

  return (
    <div className="zr-set-stack">
      {(keysFailed || data.cli.failed) && <Failed onRetry={data.reloadAll} text={t("providers.loadFailed")} />}
      {subscriptions.some(({ state }) => state.accounts.some((a) => a.loggedIn)) && (
        <SettingsGroup title={t("providers.subscriptions")} hint={t("providers.subscriptionsNote")}>
          {subscriptions.flatMap(({ provider, state }) =>
            state.accounts.filter((a) => a.loggedIn).map((a) => {
              const name = t(`providers.names.${provider.id}`)
              const users = agents.filter((x) => x.accountId === a.id).length
              return (
                <SettingRow
                  key={a.id}
                  lead={<ProviderMark provider={provider} />}
                  title={a.label === name || a.label === "" ? name : `${name} · ${a.label}`}
                  hint={t("providers.usedBy", { count: users })}
                  control={
                    <>
                      <span className="zr-status-ok"><Check size={14} aria-hidden /> {t("providers.isConnected")}</span>
                      <Button variant="secondary" size="sm" onPress={() => open(provider.id)}>{t("providers.manage")}</Button>
                    </>
                  }
                />
              )
            })
          )}
        </SettingsGroup>
      )}
      {cards.length > 0 && (
        <section className="zr-set-group">
          <header className="zr-set-head"><h2>{t("providers.others")}</h2></header>
          <div className="zr-provider-grid">
            {cards.map(({ provider, state }) => {
              const warn = summary(provider, state).warn || (provider.program !== null && cliUpdate(data.cli.clis, provider.program))
              const what = t(`providers.blurb.${provider.id}`)
              const hint = provider.account === null && provider.key === null ? `${what} · ${summary(provider, state).text.toLowerCase()}` : what
              const label = isConnected(state) ? t("providers.manage") : provider.account ? t("providers.signInAction") : provider.key ? t("providers.addKey") : t("providers.checkAgain")
              return (
                <div key={provider.id} className="zr-card zr-provider-card">
                  <div className="zr-provider-card-top">
                    <ProviderMark provider={provider} />
                    <Button variant="secondary" size="sm" aria-label={`${label}: ${t(`providers.names.${provider.id}`)}`} onPress={() => open(provider.id)}>{label}</Button>
                  </div>
                  <div>
                    <div className="zr-set-name">{t(`providers.names.${provider.id}`)}</div>
                    <div className={`zr-set-hint${warn ? " zr-set-warn" : ""}`}>{hint}</div>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}
      {subscriptions.length > 0 && (
        <SettingsGroup title={t("providers.apiKeys")} hint={t("providers.apiKeysNote")}>
          {subscriptions.map(({ provider, state }) => (
            <SettingRow
              key={provider.id}
              title={t(`providers.vendors.${provider.id as "claude" | "chatgpt"}`)}
              hint={state.key?.set ? t("providers.keyKept") : t("providers.noKeyShort")}
              control={<Button variant="secondary" size="sm" aria-label={`${state.key?.set ? t("providers.replaceKey") : t("providers.addKey")}: ${t(`providers.vendors.${provider.id as "claude" | "chatgpt"}`)}`} onPress={() => open(provider.id)}>{state.key?.set ? t("providers.replaceKey") : t("providers.addKey")}</Button>}
            />
          ))}
        </SettingsGroup>
      )}
      <CliSection program="claude" model={data.cli} onInstalled={data.reloadAll} />
    </div>
  )
}

function ProviderPage({ provider, data }: { provider: Provider; data: Data }) {
  const navigate = useNavigate()
  const state = statesOf(data).find((s) => s.provider.id === provider.id)!.state
  const agents = dataOf(data.agents.state) ?? []
  const users = agents.filter((a) => provider.harnesses.includes(a.model.split("/")[0] ?? "")).length
  const connected = isConnected(state)
  const name = t(`providers.names.${provider.id}`)
  const [error, setError] = useState<string | null>(null)

  return (
    <div className="zr-set-stack">
      <div>
        <Button variant="ghost" size="sm" onPress={() => navigate("/settings/providers")}>
          <ChevronLeft size={14} aria-hidden />
          {t("settings.providers")}
        </Button>
      </div>
      <div className="zr-provider-head">
        <ProviderMark provider={provider} size="lg" />
        <div>
          <div className="zr-provider-title">
            <h2>{name}</h2>
            <span className={`zr-pill ${connected ? "zr-pill-success" : ""}`}>{connected ? t("providers.isConnected") : t("providers.notConnected")}</span>
          </div>
          <p className="zr-set-hint">{users > 0 ? t("providers.agentsUse", { count: users }) : t("providers.noAgentsUse")}</p>
        </div>
      </div>
      {error && <Note tone="danger">{error}</Note>}
      {provider.account && <Subscriptions provider={provider.account} state={state} data={data} setError={setError} />}
      {provider.key && <KeySection provider={provider} keyName={provider.key} state={state} data={data} />}
      {provider.program && <CliSection program={provider.program} model={data.cli} onInstalled={data.reloadAll} />}
      {provider.id === "gemini" && (
        <SettingsGroup title={t("providers.cli")}>
          <SettingRow
            title={state.running ? t("providers.installed") : t("providers.notInstalled")}
            hint={state.running ? t("providers.cliHints.gemini") : t("providers.cliInstallHints.gemini")}
            control={<Button variant="secondary" size="sm" onPress={data.models.reload}>{t("providers.checkAgain")}</Button>}
          />
        </SettingsGroup>
      )}
      {!provider.cli && provider.account === null && provider.key === null && (
        <SettingsGroup title={t("providers.server")}>
          <SettingRow title={state.running ? t("providers.running") : t("providers.notRunning")} control={<Button variant="secondary" size="sm" onPress={data.models.reload}>{t("providers.checkAgain")}</Button>} />
        </SettingsGroup>
      )}
      {state.models.length > 0 && <ModelsOf state={state} />}
    </div>
  )
}

function ModelsOf({ state }: { state: ProviderState }) {
  const harnesses = [...new Set(state.models.map((m) => m.provider))]
  const keySet = state.key?.set ?? false
  return (
    <SettingsGroup title={t("providers.models")}>
      {harnesses.map((h) => {
        const list = state.models.filter((m) => m.provider === h)
        const none = !list.some((m) => m.available)
        const why = list[0]?.kind === "api" && !keySet ? t("providers.needsKey") : t("model.unavailable")
        return (
          <div key={h} className="zr-models">
            <div className="zr-models-head">{providerLabel(h)}{none && <span className="zr-tag">{why}</span>}</div>
            <ul className="zr-models-list">
              {list.map((m) => (
                <li key={m.id}>
                  <span>{m.name ?? m.id}</span>
                  {m.note && <span className="zr-set-hint">{m.note}</span>}
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </SettingsGroup>
  )
}

// ---------- subscriptions ----------

function Subscriptions({ provider, state, data, setError }: { provider: "claude" | "codex" | "antigravity"; state: ProviderState; data: Data; setError: (m: string | null) => void }) {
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
  const who = start ? t("accounts.waitingCode") : a.loggingIn ? t("accounts.signingIn") : a.loggedIn ? (a.identity ?? t("accounts.signedIn")) : t("accounts.signedOut")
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
  const step = (n: number, text: string, controls: React.ReactNode) => (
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

// ---------- API key ----------

function KeySection({ provider, keyName, state, data }: { provider: Provider; keyName: string; state: ProviderState; data: Data }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [clearing, setClearing] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const name = t(`providers.names.${provider.id}`)
  const info = state.key
  const subscription = provider.account !== null

  const save = async (next: string) => {
    setError(null)
    try {
      await engine.settings.setKey(keyName, next)
      setEditing(false)
      setValue("")
    } catch (e) {
      console.error("providers: save key", e)
      setError(t("keys.saveFailed"))
    }
    data.keys.reload()
    data.models.reload() // the models follow the keys
  }

  return (
    <div className="zr-set-stack-tight">
      <SettingsGroup title={t("providers.apiKey")}>
        {data.keys.state.kind === "failed" ? (
          <Failed onRetry={data.keys.reload} text={t("providers.loadFailed")} />
        ) : data.keys.state.kind === "loading" ? (
          <Loading />
        ) : (
          <>
            <SettingRow
              title={subscription ? t("providers.keyInstead", { name }) : t("providers.pasteKey", { name })}
              hint={info?.fromEnv ? t("keys.fromEnv") : info?.set ? t("providers.keySaved") : t("providers.noKey")}
              actions={t("keys.intro")}
              control={
                <>
                  {/* A key set in the server's environment cannot be replaced here. */}
                  {!info?.fromEnv && (
                    <Button variant="secondary" size="sm" onPress={() => { setEditing(true); setTimeout(() => field.current?.focus(), 0) }}>{info?.set ? t("providers.replaceKey") : t("providers.addKey")}</Button>
                  )}
                  {info?.set && !info.fromEnv && <Button variant="ghost" size="sm" onPress={() => setClearing(true)}>{t("common.remove")}</Button>}
                  {provider.keyUrl && <Button variant="ghost" size="sm" onPress={() => shell.openExternal(provider.keyUrl!).catch(logFailure("providers: get key"))}><ExternalLink size={14} aria-hidden />{t("providers.getKey")}</Button>}
                </>
              }
            />
            {editing && (
              <div className="zr-key-edit">
                <label className="zr-field-label" htmlFor={`key-${keyName}`}>{t("providers.pasteKey", { name })}</label>
                <input id={`key-${keyName}`} ref={field} className="zr-input" type="password" autoComplete="off" spellCheck={false} placeholder={t("keys.paste")} value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && value.trim() && void save(value.trim())} />
                <div className="zr-set-control">
                  <Button variant="ghost" size="sm" onPress={() => { setEditing(false); setValue("") }}>{t("common.cancel")}</Button>
                  <Button variant="primary" size="sm" isDisabled={value.trim() === ""} onPress={() => void save(value.trim())}>{t("common.save")}</Button>
                </div>
              </div>
            )}
          </>
        )}
      </SettingsGroup>
      {error && <Note tone="danger">{error}</Note>}
      <ConfirmDialog isOpen={clearing} title={t("keys.clearTitle", { name })} body={t("keys.clearBody")} action={t("keys.clear")} cancel={t("common.cancel")} onCancel={() => setClearing(false)} onConfirm={() => { setClearing(false); void save("") }} />
    </div>
  )
}

