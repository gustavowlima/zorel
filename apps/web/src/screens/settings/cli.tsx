// An agent CLI on its provider's page (GPUI cli.rs): its version against the latest, and the one move that fits: install
// it, update Zorel's copy, or nothing. An install shows how much has arrived, also to who left the page and came back. Check now asks the sources instead of the engine's cache.
import { t } from "@zorel/i18n"
import { Button, Note, ProgressMeter, SettingRow, SettingsGroup, SettingsSkeleton, Spinner } from "@zorel/ui"
import { Check, Download, Refresh } from "@zorel/icons"
import { useEffect, useRef, useState } from "react"
import { engine } from "../../engine"
import { m } from "./cli-messages"
import { lineOf, words } from "./cli-rules"
import { SetStack } from "./parts"
import { Failed } from "../../components/loaded"
import type { CliState } from "./types"

export interface CliModel {
  clis: readonly CliState[] | null
  failed: boolean
  reload: () => void
  setClis: (list: readonly CliState[]) => void
}

/** Whether the engine says this CLI has an update (its provider's line then says so). */
export const cliUpdate = (clis: readonly CliState[] | null, program: string) => clis?.some((c) => c.id === program && c.update) ?? false

export function CliSection({ program, model, onInstalled }: { program: CliState["id"]; model: CliModel; onInstalled: () => void }) {
  // null: nothing under way; else how much arrived (0 to 1; 1: being put in place), undefined until the engine says.
  const [share, setShare] = useState<number | null | undefined>(null)
  const [done, setDone] = useState<string | null>(null)
  const installing = share !== null
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const state = model.clis?.find((c) => c.id === program)

  const latest = state?.latest ?? ""
  const install = async () => {
    setShare(undefined)
    setError(null)
    setDone(null)
    try {
      await engine.settings.installCli(program)
      const now = await engine.settings.clis()
      model.setClis(now)
      setDone(now.find((c) => c.id === program)?.version ?? null)
      onInstalled() // the sign-ins and models follow the install
    } catch (e) {
      console.error("cli: install", e)
      setError(engineMessage(e) ?? t("providers.installFailed", { name: state?.name ?? program }))
    } finally {
      setShare(null)
    }
  }
  // One already under way (the person left and came back): asking again joins it.
  const join = useRef(install)
  join.current = install
  useEffect(() => {
    let here = true
    engine.settings.cliInstalling().then((all) => here && program in all && void join.current(), (e: unknown) => console.debug("cli: installing", e))
    return () => {
      here = false
    }
  }, [program])
  useEffect(() => {
    if (!installing) return
    const timer = setInterval(() => {
      // An answer that comes after the end changes nothing.
      engine.settings.cliInstalling().then((all) => setShare((now) => (now === null ? null : (all[program] ?? now))), (e: unknown) => console.debug("cli: installing", e))
    }, 500)
    return () => clearInterval(timer)
  }, [installing, program])

  if (!state) return model.failed ? <Failed onRetry={model.reload} /> : <SettingsSkeleton groups={[1]} label={t("common.loading")} />

  const line = words(lineOf(state), latest)
  const title = state.version ? `${state.name} ${state.version}` : state.name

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
          hint={installing ? m(share === 1 ? "finishing" : share ? "downloading" : "starting") : done ? <span role="status" className="inline-flex items-center gap-1.5 text-success"><Check size={16} aria-hidden />{m("done", { version: done })}</span> : line.text}
          tone={line.warn && !installing && !done ? "warning" : undefined}
          control={
            installing ? (
              <InstallProgress share={share ?? 0} name={state.name} />
            ) : state.version === null || state.update ? (
              <Button variant="primary" size="sm" onPress={() => void install()}>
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

/** The download's bar and figure in the action colour; what has no measure (starting, putting it in place) turns. */
function InstallProgress({ share, name }: { share: number; name: string }) {
  if (share === 0 || share === 1) return <Spinner label={t("common.loading")} />
  return (
    <div className="flex w-56 items-center gap-3">
      <ProgressMeter kind="share" share={share} color="var(--color-accent)" label={m("progress", { name })} />
      <span className="w-[4ch] flex-none text-right text-small font-medium text-accent-text tabular-nums">{Math.round(share * 100)}%</span>
    </div>
  )
}

/** The message the engine sent with a refusal, when it sent one as JSON. */
export function engineMessage(error: unknown): string | null {
  const body = (error as { body?: { message?: unknown } } | null)?.body
  return typeof body?.message === "string" && body.message !== "" ? body.message : null
}
