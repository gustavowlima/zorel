// Your day (GPUI home/your_day.rs, spec 012): the time zone, when the day starts (learned, or set by hand) and the quiet
// hours that hold pings for the morning brief. One change at a time: the engine's answer is the profile now.
import { t } from "@zorel/i18n"
import { Field, Note, Segmented, Select, SettingRow, SettingsGroup, Switch } from "@zorel/ui"
import { useMemo, useState } from "react"
import { engine } from "../../engine.ts"
import { QUIET_FROM, QUIET_TO, formatHm, parseHm, saveBody, zones, type Change } from "./your-day-rules.ts"
import type { Preferences, TimeProfile } from "./types.ts"

type Put = (change: () => Promise<Preferences>) => Promise<boolean>

/** Saves one change of the profile; false (and the reason said by the caller) when it failed. */
const save = (put: Put, profile: TimeProfile, change: Change) => put(() => engine.settings.setTimeProfile(saveBody(profile, change)))

/** The time-zone select for the language group. ponytail: a plain select over the runtime's zones; add a search box if the list proves long to scan. */
export function ZoneRow({ profile, put }: { profile: TimeProfile; put: Put }) {
  const options = useMemo(() => zones(profile.timeZone).map((z) => ({ id: z.id, label: z.label })), [profile.timeZone])
  return <SettingRow title={t("day.zone")} control={<Select size="sm" label={t("day.zone")} value={profile.timeZone} options={options} onChange={(zone) => void save(put, profile, { zone })} />} />
}

/** A time of day the person types: saved on Enter or when the field is left, and only when it is a time. */
function TimeField({ label, value, onCommit }: { label: string; value: string; onCommit: (text: string) => void }) {
  const [text, setText] = useState(value)
  const [seen, setSeen] = useState(value)
  // The profile changed under us (another save): show it.
  if (seen !== value) {
    setSeen(value)
    setText(value)
  }
  const commit = () => parseHm(text.trim()) !== null && text.trim() !== value && onCommit(text.trim())
  return <Field label={label} value={text} onChange={setText} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} isInvalid={text.trim() !== "" && parseHm(text.trim()) === null} />
}

export function YourDay({ profile, put }: { profile: TimeProfile; put: Put }) {
  const [failed, setFailed] = useState(false)
  const run = async (change: Change) => setFailed(!(await save(put, profile, change)))
  const learned = profile.dayStartSet === null
  const usual = formatHm(profile.dayStartMinutes)
  const startHint = !learned ? t("day.fixedHint") : profile.learned > 0 ? t("day.learned", { count: profile.learned, time: usual }) : t("day.notLearned", { time: usual })
  const quiet = profile.quietHours

  return (
    <SettingsGroup title={t("day.title")} hint={t("day.hint")}>
      <SettingRow
        title={t("day.start")}
        hint={startHint}
        control={
          <Segmented
            label={t("day.start")}
            value={learned ? "auto" : "fixed"}
            options={[{ id: "auto", label: t("day.auto") }, { id: "fixed", label: t("day.fixed") }]}
            onChange={(id) => void run({ dayStart: id === "fixed" ? profile.dayStartMinutes : null })}
          />
        }
        actions={!learned ? <TimeField label={t("day.start")} value={formatHm(profile.dayStartMinutes)} onCommit={(text) => void run({ dayStart: parseHm(text) })} /> : undefined}
      />
      <SettingRow
        title={t("day.quiet")}
        hint={t("day.quietHint")}
        control={<Switch aria-label={t("day.quiet")} isSelected={quiet !== null} onChange={(on) => void run({ quiet: on ? { from: QUIET_FROM, to: QUIET_TO } : null })}>{""}</Switch>}
        actions={
          quiet ? (
            <>
              <TimeField label={t("day.from")} value={quiet.from} onCommit={(from) => void run({ quiet: { from, to: quiet.to } })} />
              <TimeField label={t("day.to")} value={quiet.to} onCommit={(to) => void run({ quiet: { from: quiet.from, to } })} />
            </>
          ) : undefined
        }
      />
      {failed && <Note tone="danger">{t("day.saveFailed")}</Note>}
    </SettingsGroup>
  )
}
