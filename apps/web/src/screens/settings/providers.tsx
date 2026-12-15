// Settings › Providers (GPUI providers.rs and providers/list.rs): the signed-in subscriptions in the order Zorel uses
// them, the other providers as cards, the API keys of the vendors that also have a subscription, then the agent CLI; each
// opens its page: sign-in steps as the CLI printed them, Add account, Remove (asked first), the API key (kept in the
// system keychain by the engine), the CLI's version, whether a local server answers, and the models it offers.
// Zorel never reads a CLI's login: the engine only reports who is signed in.
import { t } from "@zorel/i18n"
import { Button, Note, Pill, SettingRow, SettingsGroup } from "@zorel/ui"
import { Check, ChevronLeft } from "@zorel/icons"
import { useState } from "react"
import { useNavigate, useParams } from "react-router"
import { CliSection, cliUpdate } from "./cli.tsx"
import { providerLabel } from "./labels.ts"
import { Hint, InlineStatus, SetStack, Tag } from "./parts.tsx"
import { Failed, Loading } from "../../components/loaded"
import { ProviderMark, Subscriptions } from "./provider-accounts.tsx"
import { KeySection } from "./provider-key.tsx"
import { PROVIDERS, hasSubscriptionAndKey, isConnected, providerPage, stateOf, summary, type Provider, type ProviderState } from "./provider-data.ts"
import { dataOf, useProviderData, type ProviderData } from "./use-provider-data.ts"

export default function Providers() {
  const provider = useParams()["*"]?.split("/")[0] || null
  const data = useProviderData()
  const page = provider ? providerPage(provider) : null
  const found = page ? PROVIDERS.find((p) => p.id === page) : undefined
  return found ? <ProviderPage provider={found} data={data} /> : <ProviderList data={data} />
}

const statesOf = (data: ProviderData) =>
  PROVIDERS.map((p) => ({ provider: p, state: stateOf(p, dataOf(data.accounts.state) ?? [], dataOf(data.keys.state), dataOf(data.models.state) ?? []) }))

/** A card's line and whether it is amber. The amber line says why: a newer CLI is out, so the note is in the text too, not only in the colour. */
function cardLine(provider: Provider, state: ProviderState, behind: boolean): { hint: string; warn: boolean } {
  const { text, warn } = summary(provider, state)
  const what = t(`providers.blurb.${provider.id}`)
  const base = provider.account === null && provider.key === null ? `${what} · ${text.toLowerCase()}` : what
  return { hint: behind ? `${base} · ${t("cli.updateShort")}` : base, warn: warn || behind }
}

function ProviderList({ data }: { data: ProviderData }) {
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
    <SetStack>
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
                      <InlineStatus tone="ok"><Check size={16} aria-hidden /> {t("providers.isConnected")}</InlineStatus>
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
        <section className="flex flex-col gap-2">
          <header><h2 className="m-0 text-body-xs leading-small font-normal text-fg-muted">{t("providers.others")}</h2></header>
          <div className="grid grid-cols-2 gap-2.5">
            {cards.map(({ provider, state }) => {
              const behind = provider.program !== null && cliUpdate(data.cli.clis, provider.program)
              const { hint, warn } = cardLine(provider, state, behind)
              // The first action that applies: manage what is connected, else sign in, else add a key, else look again.
              const actions = [[isConnected(state), t("providers.manage")], [provider.account !== null, t("providers.signInAction")], [provider.key !== null, t("providers.addKey")], [true, t("providers.checkAgain")]] as const
              const label = actions.find(([applies]) => applies)![1]
              return (
                <div key={provider.id} data-provider={provider.id} className="flex flex-col gap-4 rounded-card border border-border bg-surface p-4">
                  <div className="flex items-start justify-between">
                    <ProviderMark provider={provider} />
                    <Button variant="secondary" size="sm" aria-label={`${label}: ${t(`providers.names.${provider.id}`)}`} onPress={() => open(provider.id)}>{label}</Button>
                  </div>
                  <div>
                    <div className="font-medium">{t(`providers.names.${provider.id}`)}</div>
                    <Hint tone={warn ? "warning" : undefined}>{hint}</Hint>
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
    </SetStack>
  )
}

function ProviderPage({ provider, data }: { provider: Provider; data: ProviderData }) {
  const navigate = useNavigate()
  const state = statesOf(data).find((s) => s.provider.id === provider.id)!.state
  const agents = dataOf(data.agents.state) ?? []
  const users = agents.filter((a) => provider.harnesses.includes(a.model.split("/")[0] ?? "")).length
  const connected = isConnected(state)
  const name = t(`providers.names.${provider.id}`)
  const [error, setError] = useState<string | null>(null)

  return (
    <SetStack>
      <div>
        <Button variant="ghost" size="sm" onPress={() => navigate("/settings/providers")}>
          <ChevronLeft size={16} aria-hidden />
          {t("settings.providers")}
        </Button>
      </div>
      <div className="flex items-center gap-4">
        <ProviderMark provider={provider} size="lg" />
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="m-0 text-lead leading-lead font-semibold">{name}</h2>
            <Pill tone={connected ? "success" : "neutral"}>{connected ? t("providers.isConnected") : t("providers.notConnected")}</Pill>
          </div>
          <Hint>{users > 0 ? t("providers.agentsUse", { count: users }) : t("providers.noAgentsUse")}</Hint>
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
    </SetStack>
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
          <div key={h} className="flex flex-col gap-2 py-3">
            <div className="flex items-center gap-2 text-fg-muted">{providerLabel(h)}{none && <Tag>{why}</Tag>}</div>
            <ul className="m-0 grid list-none grid-cols-2 gap-x-6 gap-y-2 p-0">
              {list.map((m) => (
                <li key={m.id} className="flex min-w-0 flex-col">
                  <span>{m.name ?? m.id}</span>
                  {m.note && <Hint>{m.note}</Hint>}
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </SettingsGroup>
  )
}
