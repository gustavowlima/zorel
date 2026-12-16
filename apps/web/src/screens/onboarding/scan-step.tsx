// Your AIs: what this computer already has, found live (the AIs' sign-ins and local models), in one card. Claude or ChatGPT:
// found and signed in, installed and signed out (Sign in), or missing (Install). Gemini (Antigravity) has no sign-in command: it
// asks for the Google account the first time `agy` runs. Local models (Ollama, LM Studio) are running on this computer.
import type { ProviderAccount } from "@zorel/client"
import { BrandMark } from "../../shell/brand-mark"
import { defineMessages } from "../../state/messages"
import { t } from "@zorel/i18n"
import { Button, Spinner } from "@zorel/ui"
import { Check, Copy, Refresh } from "@zorel/icons"
import { providerLabel } from "../usage/rules"
import { Head } from "./hello-step"
import { CardRows, Hero, NOTE, OkBadge, Row, Tile } from "./rows"
import { builderModel, type CliId } from "./rules"
import type { Scan } from "./use-scan"

type EngineState = "reading" | "missing" | "signedOut" | "signingIn" | "ready" | "terminal"

/** Where a subscription's AI stands: no account is "missing" once the lists are read, "reading" before. */
function subscriptionState(account: ProviderAccount | undefined, loaded: boolean): EngineState {
  if (!account) return loaded ? "missing" : "reading"
  if (account.loggedIn) return "ready"
  if (account.loggingIn) return "signingIn"
  return account.installed ? "signedOut" : "missing"
}

interface ScanProps {
  name: string
  scan: Scan | null
  installing: ReadonlySet<CliId>
  /** Each provider's sign-in page, as the engine gave it when the sign-in began (open again while it waits). */
  links: Readonly<Record<string, string>>
  copied: boolean
  error: string | null
  onInstall: (cli: CliId, name: string) => void
  onSignIn: (provider: "claude" | "codex", accountId: string) => void
  onOpenLink: (url: string) => void
  onCopy: () => void
  onAgain: () => void
  onApiKey: () => void
}

export function ScanStep(p: ScanProps) {
  const loaded = p.scan !== null
  const accounts = p.scan?.accounts ?? []
  const account = (provider: string) => accounts.find((a) => a.provider === provider && a.isDefault)
  // "I found your AIs" only once one is.
  const key = p.scan && builderModel(p.scan.models) !== null ? "aisTitle" : "scanTitle"
  const title = p.name === "" ? t(`firstRun.${key}Anon`) : t(`firstRun.${key}`, { name: p.name })
  return (
    <>
      <Hero><span className="relative inline-flex size-40 items-center justify-center rounded-full" aria-hidden><i className="zr-onb-turn absolute inset-0 rounded-full bg-[conic-gradient(from_200deg,transparent_0deg,var(--color-accent-line)_60deg,transparent_61deg)] opacity-60" style={{ animationDuration: "4s" }} /><span className="relative inline-flex size-12.5 items-center justify-center rounded-full bg-surface text-fg ring-1 ring-border"><BrandMark className="size-6" /></span></span></Hero>
      <Head title={title} lede={t("firstRun.aisLede")} />
      <div className="mt-9 w-full max-w-130">
        <CardRows>
          <Subscription provider="claude" cli="claude" account={account("claude")} loaded={loaded} {...p} />
          <Subscription provider="codex" cli="codex" account={account("codex")} loaded={loaded} {...p} />
          <Antigravity {...p} />
          <Local {...p} />
        </CardRows>
        <div className="mt-2.5 flex justify-center gap-1">
          <Button variant="ghost" size="sm" onPress={p.onApiKey}>{t("firstRun.useKey")}</Button>
          <Button variant="ghost" size="sm" onPress={p.onAgain}>{t("firstRun.checkAgain")}</Button>
        </div>
        {loaded && !hasAnyAi(p.scan) && <p className={NOTE} role="note">{note("noAi")}</p>}
        {p.error && <p className="mt-3 mb-0 text-center text-danger" role="alert">{p.error}</p>}
      </div>
    </>
  )
}

/** Something that can answer already: a signed-in account or an available model. */
const hasAnyAi = (scan: ScanProps["scan"]): boolean => (scan?.accounts ?? []).some((a) => a.loggedIn) || (scan?.models ?? []).some((m) => m.available)

const note = defineMessages({
  en: { noAi: "No AI is connected yet, so your agent can't reply for now. You can go on and connect one later in Settings, under Providers." },
  "pt-BR": { noAi: "Nenhuma IA conectada ainda, então seu agente ainda não consegue responder. Dá para continuar e conectar uma depois em Configurações, em Provedores." }
})

function Subscription({ provider, cli, account, loaded, installing, links, onInstall, onSignIn, onOpenLink }: ScanProps & { provider: "claude" | "codex"; cli: CliId; account: ProviderAccount | undefined; loaded: boolean }) {
  const busy = installing.has(cli)
  const state = subscriptionState(account, loaded)
  const engineName = t(`firstRun.engines.${provider}`)
  const status = busy ? t("firstRun.installing") : state === "ready" ? (account?.identity ?? t("accounts.signedIn")) : state === "terminal" ? "" : t(`firstRun.engineState.${state}`)
  const link = links[provider]
  let action: React.ReactNode
  if (state === "ready") action = <OkBadge label={t("firstRun.aisConnected")} />
  else if (state === "missing") action = <Button variant="ghost" size="sm" isDisabled={busy || !account} onPress={() => onInstall(cli, engineName)}>{t("providers.install")}</Button>
  else if (state === "signedOut" || state === "signingIn")
    action = (
      <span className="flex items-center gap-2">
        {state === "signingIn" && link && <Button variant="secondary" size="sm" onPress={() => onOpenLink(link)}>{t("accounts.openLogin")}</Button>}
        <Button variant="secondary" size="sm" isDisabled={state === "signingIn"} onPress={() => account && onSignIn(provider, account.id)}>{t("accounts.signIn")}</Button>
      </span>
    )
  else action = <Spinner label={t("common.loading")} />
  return <Row tile={<Tile light>{provider === "claude" ? "C" : "G"}</Tile>} title={engineName} hint={status} control={action} />
}

function Antigravity({ scan, installing, copied, onInstall, onCopy, onAgain }: ScanProps) {
  const busy = installing.has("antigravity")
  const ready = scan?.models.some((m) => m.provider === "antigravity" && m.available) ?? false
  const entry = scan?.cli?.find((c) => c.id === "antigravity")
  const state: EngineState = ready ? "ready" : scan === null || (scan.cli === null && !entry) ? "reading" : entry?.version ? "terminal" : "missing"
  const engineName = t("firstRun.engines.antigravity")
  // Connected, the badge already says so: the line under the name only says what the badge cannot.
  const status = ready ? undefined : busy ? t("firstRun.installing") : t(`firstRun.engineState.${state}`)
  let action: React.ReactNode
  if (state === "ready") action = <OkBadge label={t("firstRun.aisConnected")} />
  else if (state === "missing") action = <Button variant="ghost" size="sm" isDisabled={busy} onPress={() => onInstall("antigravity", engineName)}>{t("providers.install")}</Button>
  else if (state === "terminal")
    action = (
      <span className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onPress={onCopy}>{copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}{copied ? t("firstRun.copied") : t("firstRun.copy")}</Button>
        <Button variant="secondary" size="sm" onPress={onAgain}><Refresh size={16} aria-hidden />{t("firstRun.checkAgain")}</Button>
      </span>
    )
  else action = <Spinner label={t("common.loading")} />
  return <Row tile={<Tile light>A</Tile>} title={engineName} hint={status} control={action} />
}

function Local({ scan }: ScanProps) {
  const found = [...new Set((scan?.models ?? []).filter((m) => (m.provider === "ollama" || m.provider === "lmstudio") && m.available).map((m) => providerLabel(m.provider)))]
  const loaded = scan !== null
  const status = !loaded ? t("firstRun.engineState.reading") : found.length === 0 ? t("firstRun.localNone") : t("firstRun.localFound", { names: found.join(", ") })
  const action = !loaded ? <Spinner label={t("common.loading")} /> : found.length === 0 ? null : <OkBadge label={t("firstRun.aisReady")} />
  return <Row tile={<Tile>L</Tile>} title={t("firstRun.localModels")} hint={status} control={action} />
}
