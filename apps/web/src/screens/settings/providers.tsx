// Settings › Providers (GPUI providers.rs and providers/list.rs): the signed-in subscriptions in the order Zorel uses
// them, the other providers as rows, the API keys of the vendors that also have a subscription, then the agent CLI; each
// opens its page: sign-in steps as the CLI printed them, Add account, Remove (asked first), the API key (kept in the
// system keychain by the engine), the CLI's version, whether a local server answers, and the models it offers.
// Zorel never reads a CLI's login: the engine only reports who is signed in.
import { t } from "@zorel/i18n"
import { Button, Note, Pill, SettingRow, SettingsGroup , SettingsSkeleton, usePhone } from "@zorel/ui"
import { Check } from "@zorel/icons"
import { useState } from "react"
import { useNavigate, useParams } from "react-router"
import { CliSection, cliUpdate } from "./cli"
import { providerLabel } from "./labels"
import { Hint, InlineStatus, SetStack, Tag } from "./parts"
import { Failed } from "../../components/loaded"
import { ProviderMark, Subscriptions } from "./provider-accounts"
import { BackButton } from "./sections-b/ui"
import { KeySection } from "./provider-key"
import { PROVIDERS, hasSubscriptionAndKey, isConnected, isMissing, needsProgram, providerPage, stateOf, summary, type Provider, type ProviderState } from "./provider-data"
import { dataOf, useProviderData, type ProviderData } from "./use-provider-data"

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

/** How many agents run on a provider's models, with a subscription or a key: the list and the page say the same. */
function agentsLine(provider: Provider, agents: readonly { model: string }[]): string {
  const count = agents.filter((a) => provider.harnesses.includes(a.model.split("/")[0] ?? "")).length
  return count > 0 ? t("providers.agentsUse", { count }) : t("providers.noAgentsUse")
}

function ProviderList({ data }: { data: ProviderData }) {
  const navigate = useNavigate()
  const open = (id: string) => navigate(`/settings/providers/${id}`)
  if (data.accounts.state.kind === "loading") return <SettingsSkeleton groups={[2, 3]} label={t("common.loading")} />
  if (data.accounts.state.kind === "failed") return <Failed detail={data.accounts.state.message} onRetry={data.reloadAll} text={t("providers.loadFailed")} />
  const agents = dataOf(data.agents.state) ?? []
  const states = statesOf(data)
  const signed = (p: Provider, s: ProviderState) => hasSubscriptionAndKey(p) && s.accounts.some((a) => a.loggedIn)
  const subscriptions = states.filter(({ provider }) => hasSubscriptionAndKey(provider))
  const cards = states.filter(({ provider, state }) => !signed(provider, state))
  const anySigned = subscriptions.some(({ state }) => state.accounts.some((a) => a.loggedIn))
  const keysFailed = data.keys.state.kind === "failed"

  return (
    <SetStack>
      {(keysFailed || data.cli.failed) && <Failed onRetry={data.reloadAll} text={t("providers.loadFailed")} />}
      {anySigned && (
        <SettingsGroup title={t("providers.subscriptions")}>
          {subscriptions.filter(({ provider, state }) => signed(provider, state)).map(({ provider, state }) => (
            <SettingRow
              key={provider.id}
              lead={<ProviderMark provider={provider} />}
              title={t(`providers.names.${provider.id}`)}
              hint={`${t("providers.accountsConnected", { count: state.accounts.filter((a) => a.loggedIn).length })} · ${agentsLine(provider, agents).toLowerCase()}`}
              control={
                <>
                  <InlineStatus tone="ok"><Check size={16} aria-hidden /> {t("providers.isConnected")}</InlineStatus>
                  <Button variant="secondary" size="sm" onPress={() => open(provider.id)}>{t("providers.manage")}</Button>
                </>
              }
            />
          ))}
        </SettingsGroup>
      )}
      {cards.length > 0 && (
        <SettingsGroup {...(anySigned && { title: t("providers.others") })}>
          {cards.map(({ provider, state }) => {
            const behind = provider.program !== null && cliUpdate(data.cli.clis, provider.program)
            const { hint, warn } = cardLine(provider, state, behind)
            // The first action that applies: manage what is connected, else install, else sign in, else add a key, else look again (a local server).
            const actions = [[isConnected(state), t("providers.manage")], [isMissing(provider, state), t("providers.install")], [provider.account !== null, t("providers.signInAction")], [provider.key !== null, t("providers.addKey")], [true, t("providers.checkAgain")]] as const
            const label = actions.find(([applies]) => applies)![1]
            return (
              <SettingRow key={provider.id} lead={<ProviderMark provider={provider} />}
                title={t(`providers.names.${provider.id}`)} hint={hint} tone={warn ? "warning" : undefined}
                control={<Button variant="secondary" size="sm" aria-label={`${label}: ${t(`providers.names.${provider.id}`)}`} onPress={() => open(provider.id)}>{label}</Button>} />
            )
          })}
        </SettingsGroup>
      )}
    </SetStack>
  )
}

function ProviderPage({ provider, data }: { provider: Provider; data: ProviderData }) {
  const navigate = useNavigate()
  const state = statesOf(data).find((s) => s.provider.id === provider.id)!.state
  const agents = dataOf(data.agents.state) ?? []
  const connected = isConnected(state)
  const missing = isMissing(provider, state)
  const name = t(`providers.names.${provider.id}`)
  const [error, setError] = useState<string | null>(null)
  // On a phone the top bar has the page's heading already.
  const phone = usePhone()
  const Title = phone ? "h2" : "h1"
  // Keyed: the program's section moves down once installed and keeps its "installed" line.
  const subscriptions = provider.account && <Subscriptions key="subscriptions" provider={provider.account} name={name} state={state} data={data} setError={setError} />
  const key = provider.key && <KeySection key="key" provider={provider} keyName={provider.key} state={state} data={data} />
  const program = provider.program && <CliSection key="program" program={provider.program} model={data.cli} onInstalled={data.reloadAll} />

  return (
    <SetStack>
      <div className="flex items-center gap-3">
        {!phone && <BackButton label={t("settings.providers")} onPress={() => navigate("/settings/providers")} />}
        <ProviderMark provider={provider} size="lg" />
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Title className="m-0 text-headline leading-headline font-semibold tracking-[-0.03em]">{name}</Title>
            <Pill tone={connected ? "success" : "neutral"}>{connected ? t("providers.isConnected") : t(missing ? "providers.notInstalled" : "providers.notConnected")}</Pill>
          </div>
          <Hint>{agentsLine(provider, agents)}</Hint>
        </div>
      </div>
      {error && <Note tone="danger">{error}</Note>}
      {needsProgram(provider, state) ? [program, key] : [subscriptions, key, program]}
      {provider.id === "gemini" && (
        <SettingsGroup title={t("providers.cli")}>
          <SettingRow
            title={state.running ? t("providers.installed") : name}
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
      {!missing && state.models.length > 0 && <ModelsOf state={state} />}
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
            <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-x-6 gap-y-2 p-0">
              {list.map((m) => (
                <li key={m.id} className="flex min-w-0 flex-col">
                  <span className="[overflow-wrap:anywhere]">{m.name ?? m.id}</span>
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
