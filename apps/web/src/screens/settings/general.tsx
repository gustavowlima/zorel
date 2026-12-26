// Settings › General (GPUI settings/mod.rs `general`): Language and region, Startup, Notifications, Agents (how many work
// at once, and in one chat), Backup models (part B's group), Memory, Your day and Updates. The engine's preferences save
// as they change; the language, the accent and the steps' fold are kept on this computer.
import { formatCompact, t } from "@zorel/i18n"
import { setLanguagePref, languagePref, type LanguagePref } from "@zorel/i18n"
import { SetStack } from "./parts"
import { Note, Select, SettingRow, SettingsGroup , SettingsSkeleton } from "@zorel/ui"
import { useState } from "react"
import { BackupsGroup } from "./sections-b/index"
import { AboutGroup } from "./about"
import { MemoryGroup } from "./memory"
import { StartupGroup } from "./startup"
import { YourDay, ZoneRow } from "./your-day"
import { Failed } from "../../components/loaded"
import { usePreferences } from "./prefs"
import { engine } from "../../engine"

/** Agents at once: no limit (0), then 1 to 12 (the prototype's list). */
const MAX_RUNNING = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
const PER_CHAT = [0, 1, 2, 3, 4, 6, 8]
/** Tasks one chat waits for at once (the default is 4). */
const OPEN_TASKS = [1, 2, 3, 4, 6, 8, 12]
/** Automatic turns per agent per hour: no limit (0), then the usual steps (the default is 30). */
const AUTOMATIC_PER_HOUR = [0, 10, 20, 30, 50, 100]
/** Input tokens per session, within the server's bounds (the default is 60 000). */
const SESSION_CONTEXT = [20_000, 40_000, 60_000, 100_000, 150_000, 200_000, 400_000]

const countOptions = (choices: readonly number[]) => choices.map((n) => ({ id: String(n), label: n === 0 ? t("agentsLimit.noLimit") : String(n) }))
const tokenOptions = (choices: readonly number[]) => choices.map((n) => ({ id: String(n), label: formatCompact(n) }))

/** The interface language: the system's, or one chosen (each in its own words, so it can be found whatever the current one is). */
export function LanguageSelect({ label }: { label: string }) {
  const [value, setValue] = useState<LanguagePref>(languagePref)
  return (
    <Select
      size="sm"
      label={label}
      value={value}
      options={[
        { id: "system", label: t("appearance.languageSystem") },
        { id: "en", label: "English" },
        { id: "pt-BR", label: "Português (Brasil)" }
      ]}
      onChange={(next) => {
        setValue(next as LanguagePref)
        setLanguagePref(next as LanguagePref)
        // The language is read once per page load: changing it reloads the app.
        try {
          window.location.reload()
        } catch (error) {
          console.error("language: reload", error)
        }
      }}
    />
  )
}

export default function General() {
  const { state, error, load, put } = usePreferences()

  if (state.kind === "loading") return <SettingsSkeleton groups={[2, 2, 1]} label={t("common.loading")} />
  if (state.kind === "failed") return <Failed detail={state.message} onRetry={load} />
  const prefs = state.data

  return (
    <SetStack>
      {error && <Note tone="danger">{error}</Note>}
      <SettingsGroup title={t("settings.general.language.group")}>
        <SettingRow title={t("settings.general.language.title")} hint={t("settings.general.language.hint")} control={<LanguageSelect label={t("settings.general.language.title")} />} />
        <ZoneRow profile={prefs.timeProfile} put={put} />
      </SettingsGroup>
      <StartupGroup />
      <SettingsGroup title={t("agentsLimit.title")}>
        <SettingRow
          title={t("agentsLimit.atOnce")}
          hint={t("settings.general.agents.atOnceHint")}
          control={<Select size="sm" label={t("agentsLimit.atOnce")} value={String(prefs.maxRunning)} options={countOptions(MAX_RUNNING)} onChange={(v) => void put(() => engine.settings.setMaxRunning(Number(v)))} />}
        />
        <SettingRow
          title={t("agentsLimit.perChat")}
          hint={t("agentsLimit.perChatHint")}
          control={<Select size="sm" label={t("agentsLimit.perChat")} value={String(prefs.maxPerChat)} options={countOptions(PER_CHAT)} onChange={(v) => void put(() => engine.settings.setMaxPerChat(Number(v)))} />}
        />
        <SettingRow
          title={t("agentsLimit.openTasks")}
          hint={t("agentsLimit.openTasksHint")}
          control={<Select size="sm" label={t("agentsLimit.openTasks")} value={String(prefs.maxOpenTasks)} options={countOptions(OPEN_TASKS)} onChange={(v) => void put(() => engine.settings.setMaxOpenTasks(Number(v)))} />}
        />
        <SettingRow
          title={t("agentsLimit.perHour")}
          hint={t("agentsLimit.perHourHint")}
          control={<Select size="sm" label={t("agentsLimit.perHour")} value={String(prefs.maxAutomaticPerHour)} options={countOptions(AUTOMATIC_PER_HOUR)} onChange={(v) => void put(() => engine.settings.setMaxAutomatic(Number(v)))} />}
        />
        <SettingRow
          title={t("agentsLimit.sessionContext")}
          hint={t("agentsLimit.sessionContextHint")}
          control={<Select size="sm" label={t("agentsLimit.sessionContext")} value={String(prefs.sessionMaxContext)} options={tokenOptions(SESSION_CONTEXT)} onChange={(v) => void put(() => engine.settings.setSessionMaxContext(Number(v)))} />}
        />
      </SettingsGroup>
      <BackupsGroup />
      <MemoryGroup model={prefs.memoryModel} put={put} />
      <YourDay profile={prefs.timeProfile} put={put} />
      <AboutGroup />
    </SetStack>
  )
}
