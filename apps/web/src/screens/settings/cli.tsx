// An agent CLI on its provider's page (GPUI cli.rs): its version against the latest, and the one move that fits: install
// it, update Zorel's copy, or nothing. Check now asks the sources instead of the engine's cache.
import { t } from "@zorel/i18n"
import { Button, Note, SettingRow, SettingsGroup } from "@zorel/ui"
import { Download, Refresh } from "@zorel/icons"
import { useState } from "react"
import { engine } from "../../engine.ts"
import { lineOf, words } from "./cli-rules.ts"
import { SetStack } from "./parts.tsx"
import { Failed, Loading } from "../../components/loaded"
import type { CliState } from "./types.ts"

export interface CliModel {
  clis: readonly CliState[] | null
  failed: boolean
  reload: () => void
  setClis: (list: readonly CliState[]) => void
}

/** Whether the engine says this CLI has an update (its provider's line then says so). */
export const cliUpdate = (clis: readonly CliState[] | null, program: string) => clis?.some((c) => c.id === program && c.update) ?? false

export function CliSection({ program, model, onInstalled }: { program: CliState["id"]; model: CliModel; onInstalled: () => void }) {
  const [installing, setInstalling] = useState(false)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const state = model.clis?.find((c) => c.id === program)

  if (!state) return model.failed ? <Failed onRetry={model.reload} /> : <SettingsGroup title={t("cli.title")}><Loading /></SettingsGroup>

  const latest = state.latest ?? ""
  const line = words(lineOf(state), latest)
  const title = state.version ? `${state.name} ${state.version}` : state.name

  const install = async () => {
    if (installing) return
    setInstalling(true)
    setError(null)
    try {
      await engine.settings.installCli(program)
      model.reload()
      onInstalled() // the sign-ins and models follow the install
    } catch (e) {
      console.error("cli: install", e)
      setError(engineMessage(e) ?? t("providers.installFailed", { name: state.name }))
    } finally {
      setInstalling(false)
    }
  }
  const check = async () => {
    if (checking) return
    setChecking(true)
    setError(null)
    try {
      model.setClis(await engine.settings.clis(true))
    } catch (e) {
      console.error("cli: check", e)
      setError(t("cli.checkFailed"))
    } finally {
      setChecking(false)
    }
  }

  return (
    <SetStack tight>
      <SettingsGroup title={t("cli.title")}>
        <SettingRow
          title={title}
          hint={line.text}
          tone={line.warn ? "warning" : undefined}
          control={
            state.version === null || state.update ? (
              <Button variant="primary" size="sm" isDisabled={installing} onPress={() => void install()}>
                <Download size={16} aria-hidden />
                {state.version ? t("cli.update", { latest }) : t("providers.install")}
              </Button>
            ) : (
              <Button variant="ghost" size="sm" isDisabled={checking} onPress={() => void check()}>
                <Refresh size={16} aria-hidden />
                {t("cli.checkNow")}
              </Button>
            )
          }
        />
      </SettingsGroup>
      {error && <Note tone="danger">{error}</Note>}
    </SetStack>
  )
}

/** The message the engine sent with a refusal, when it sent one as JSON. */
export function engineMessage(error: unknown): string | null {
  const body = (error as { body?: { message?: unknown } } | null)?.body
  return typeof body?.message === "string" && body.message !== "" ? body.message : null
}
