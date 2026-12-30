// Your AIs: what this computer already has, found live. Claude or ChatGPT: signed in, installed and signed out (Sign in), or
// missing (Install). Gemini (Antigravity) has no sign-in command: it asks for the Google account the first time `agy` runs.
// Local models (Ollama, LM Studio) are running on this computer. It comes last: the one step with work in it, once the person knows what it is for.
import { t } from "@zorel/i18n"
import { Button, Spinner } from "@zorel/ui"
import { Check, Copy } from "@zorel/icons"
import type { ReactNode } from "react"
import { type LOGOS, LogoTile } from "../../components/logo-tile"
import { SignInDialog } from "../settings/sign-in"
import { m as signInText } from "../settings/sign-in-messages"
import { providerLabel } from "../usage/rules"
import { Head } from "./chrome"
import { m } from "./messages"
import { ENGINES, engineState, hasAnyAi, isLocal, type Engine } from "./rules"
import { openUrl, type Ais } from "./use-ais"

/** The shipped logo each AI goes by. */
const LOGO: Record<Engine, (typeof LOGOS.providers)[number]> = { claude: "claude", codex: "codex", antigravity: "gemini", local: "ollama" }

interface ScanProps {
  /** The agent the AI is for. */
  name: string
  ais: Ais
  onApiKey: () => void
}

export function ScanStep({ name, ais, onApiKey }: ScanProps) {
  const signing = ais.signingIn
  const account = ais.scan?.accounts.find((a) => a.id === signing?.accountId)
  return (
    <>
      <Head title={m(hasAnyAi(ais.scan) ? "aiFound" : "aiTitle", { name })} lede={m(ais.scan && !ais.failed && !hasAnyAi(ais.scan) ? "noAi" : "connectLede", { name })} />
      {ais.failed ? (
        <p className="m-0 text-fg-secondary" role="alert">{m("readFailed")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {/* Local models have nothing to press: they are listed once found. */}
          {ENGINES.filter((engine) => engine !== "local" || engineState(engine, ais.scan) === "ready").map((engine) => <EngineRow key={engine} engine={engine} ais={ais} />)}
        </ul>
      )}
      <div className="flex gap-8">
        <Button variant="link" className="px-0! text-fg-muted touch:min-h-11" onPress={onApiKey}>{t("firstRun.useKey")}</Button>
        <Button variant="link" className="px-0! text-fg-muted touch:min-h-11" onPress={ais.reload}>{t("firstRun.checkAgain")}</Button>
      </div>
      {signing && account && <SignInDialog name={nameOf(signing.provider)} account={account} onChanged={ais.reload} onClose={ais.closeSignIn} />}
    </>
  )
}

const nameOf = (engine: Engine) => (engine === "local" ? t("firstRun.localModels") : t(`firstRun.engines.${engine}`))

function EngineRow({ engine, ais }: { engine: Engine; ais: Ais }) {
  const label = nameOf(engine)
  return (
    <li data-row data-on={engineState(engine, ais.scan) === "ready" || undefined} className="-mx-3 flex min-h-16 items-center gap-4 rounded-item px-3 py-2 transition-colors duration-300 data-on:bg-accent-soft">
      <LogoTile kind="providers" name={label} ids={[LOGO[engine]]} className="inline-flex size-8 flex-none items-center justify-center rounded-item" />
      <div className="min-w-0 flex-1">
        <div className="font-medium">{label}</div>
        <div className="text-small leading-small text-fg-muted">{statusOf(engine, ais)}</div>
      </div>
      <EngineAction engine={engine} label={label} ais={ais} />
    </li>
  )
}

/** The line under the name; connected, it says who is signed in and leaves "Connected" to the row's end. */
function statusOf(engine: Engine, { scan, installing }: Ais): string | null {
  if (engine !== "local" && installing.has(engine)) return t("firstRun.installing")
  const state = engineState(engine, scan)
  if (state !== "ready") return engine === "local" && state === "missing" ? t("firstRun.localNone") : t(`firstRun.engineState.${state}`)
  if (engine === "local") return t("firstRun.localFound", { names: [...new Set(scan?.models.filter(isLocal).map((x) => providerLabel(x.provider)))].join(", ") })
  return scan?.accounts.find((a) => a.provider === engine)?.identity ?? null
}

function EngineAction({ engine, label, ais }: { engine: Engine; label: string; ais: Ais }): ReactNode {
  const { scan, installing, links, copied } = ais
  const state = engineState(engine, scan)
  if (state === "reading" || (engine !== "local" && installing.has(engine))) return <Spinner label={t("common.loading")} />
  if (state === "ready") return <span className="text-small text-fg-muted">{t("firstRun.aisConnected")}</span>
  if (engine === "local") return null
  if (state === "terminal") return <Button size="sm" className="touch:min-h-11" onPress={() => void ais.copyAgy()}>{copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}{copied ? t("firstRun.copied") : t("firstRun.copy")}</Button>
  const account = scan?.accounts.find((a) => a.provider === engine)
  if (state === "missing") return <Button size="sm" className="touch:min-h-11" isDisabled={engine !== "antigravity" && !account} onPress={() => void ais.install(engine, label)}>{t("providers.install")}</Button>
  const link = links[engine]
  if (state === "signingIn" && link) return <Button size="sm" className="touch:min-h-11" onPress={() => openUrl(link)}>{t("accounts.openLogin")}</Button>
  return <Button size="sm" className="touch:min-h-11" onPress={() => account && engine !== "antigravity" && void ais.signIn(engine, account.id)}>{state === "signingIn" ? signInText("resume") : t("accounts.signIn")}</Button>
}
