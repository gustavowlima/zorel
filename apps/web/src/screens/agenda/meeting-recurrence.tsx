import type { Engine } from "@zorel/client"
import { locale } from "@zorel/i18n"
import { Button, DatePicker, Field, Select, SelectField, cx } from "@zorel/ui"
import type { ReactNode } from "react"
import { m } from "./messages"
import { addDays, parseDay, startOfDay, weekdayOfDay, type Day } from "./time"

type Repeat = Parameters<Engine["agenda"]["createMeeting"]>[0]["repeat"]
type Rule = Exclude<NonNullable<Repeat>, string>
type Frequency = Rule["frequency"]

const DAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const
const FREQUENCIES = ["daily", "weekly", "monthly", "yearly"] as const
const FULL_SELECT = "min-w-0 [&>button]:w-full [&>button]:min-w-0 [&_.zr-select-value_.zr-menu-label]:truncate"

export interface RecurrenceDraft {
  mode: Frequency | "never" | "weekdays" | "custom"
  frequency: Frequency
  interval: string
  weekdays: typeof DAYS[number][] | null
  monthly: "date" | "weekday"
  end: "never" | "date" | "count"
  date: Day | null
  count: string
}

export const initialRecurrence: RecurrenceDraft = {
  mode: "never", frequency: "weekly", interval: "1", weekdays: null, monthly: "date", end: "never", date: null, count: "10"
}

export function recurrenceValue(draft: RecurrenceDraft, day: Day, zone: string, allDay: boolean): Repeat | null {
  if (draft.mode === "never") return undefined
  if (draft.mode === "weekdays") return { frequency: "weekly", interval: 1, weekdays: DAYS.slice(0, 5) }
  if (draft.mode !== "custom") return draft.mode
  const interval = Number(draft.interval)
  const count = Number(draft.count)
  const weekdays = draft.weekdays ?? [DAYS[weekdayOfDay(day)]!]
  const until = draft.date ?? day
  if (!Number.isInteger(interval) || interval < 1 || interval > 999) return null
  if (draft.frequency === "weekly" && weekdays.length === 0) return null
  if (draft.end === "count" && (!Number.isInteger(count) || count < 1 || count > 1000)) return null
  if (draft.end === "date" && (!parseDay(until) || until < day)) return null

  const weeklyDays = draft.frequency === "weekly" ? DAYS.filter((value) => weekdays.includes(value)) : undefined
  const byOrdinal = draft.frequency === "monthly" && draft.monthly === "weekday"
  const ordinal = byOrdinal ? ([1, 2, 3, 4, 5] as const)[Math.ceil(parseDay(day)!.day / 7) - 1] : undefined
  const selected = byOrdinal ? [DAYS[weekdayOfDay(day)]!] : weeklyDays
  let end: Rule["end"]
  if (draft.end === "count") end = { kind: "count", count }
  if (draft.end === "date") {
    if (allDay) end = { kind: "date", date: until }
    else {
      try { end = { kind: "time", at: startOfDay(addDays(until, 1), zone) - 1000 } }
      catch { return null }
    }
  }
  return { frequency: draft.frequency, interval, ...(selected && { weekdays: selected }), ...(ordinal && { ordinal }), ...(end && { end }) }
}

export function MeetingRecurrence({ value, day, onChange, children }: { value: RecurrenceDraft; day: Day; onChange: (value: RecurrenceDraft) => void; children: ReactNode }) {
  const update = (patch: Partial<RecurrenceDraft>) => onChange({ ...value, ...patch })
  const weekdays = value.weekdays ?? [DAYS[weekdayOfDay(day)]!]
  const weekday = new Intl.DateTimeFormat(locale(), { weekday: "long", timeZone: "UTC" })
  const weekdayShort = new Intl.DateTimeFormat(locale(), { weekday: "short", timeZone: "UTC" })
  const modes = [
    { id: "never", label: m("repeatNever") }, { id: "daily", label: m("repeatDaily") },
    { id: "weekly", label: m("repeatWeekly") }, { id: "monthly", label: m("repeatMonthly") },
    { id: "yearly", label: m("repeatYearly") }, { id: "weekdays", label: m("seriesWeekdays") }, { id: "custom", label: m("seriesCustom") }
  ]
  return (
    <div className="grid min-w-0 gap-2">
      <div className="flex min-h-(--field-h) min-w-0 flex-wrap items-center gap-1">
        <Select label={m("repetition")} variant="toolbar" className="min-w-0 [&_.zr-menu-label]:truncate" options={modes} value={value.mode} onChange={(mode) => {
          if (mode === "never" || mode === "custom" || mode === "weekdays" || FREQUENCIES.some((frequency) => frequency === mode)) update({ mode: mode as RecurrenceDraft["mode"] })
        }} />
        {children}
      </div>
      {value.mode === "custom" && (
        <div className="grid min-w-0 gap-3 pb-1">
          <div className="grid grid-cols-[minmax(5rem,0.4fr)_minmax(0,1fr)] items-end gap-2">
            <Field label={m("seriesEvery")} className="min-w-0" inputClassName="w-full min-w-0" type="number" inputMode="numeric" value={value.interval} onChange={(interval) => update({ interval })} size="sm" />
            <Select className={FULL_SELECT} label={m("repetition")} size="sm" value={value.frequency} options={[
              { id: "daily", label: m("seriesDay") }, { id: "weekly", label: m("seriesWeek") },
              { id: "monthly", label: m("seriesMonth") }, { id: "yearly", label: m("seriesYear") }
            ]} onChange={(id) => {
              const frequency = FREQUENCIES.find((option) => option === id)
              if (frequency) update({ frequency })
            }} />
          </div>
          {value.frequency === "weekly" && (
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend className="mb-1.5 p-0 text-small font-medium text-fg">{m("seriesOn")}</legend>
              <div className="grid grid-cols-7 gap-1">
                {DAYS.map((id, index) => {
                  const pressed = weekdays.includes(id)
                  const label = weekday.format(Date.UTC(2024, 0, index + 1))
                  return (
                    <Button key={id} size="sm" aria-label={label} aria-pressed={pressed}
                      className={cx("min-w-0 px-0 text-small-sm capitalize @min-[17rem]:text-small", pressed && "bg-accent-soft text-accent-text data-[hovered]:bg-accent-soft")}
                      onPress={() => update({ weekdays: pressed ? weekdays.filter((selected) => selected !== id) : [...weekdays, id] })}>
                      {weekdayShort.format(Date.UTC(2024, 0, index + 1)).replace(/\.$/, "")}
                    </Button>
                  )
                })}
              </div>
            </fieldset>
          )}
          {value.frequency === "monthly" && (
            <SelectField label={m("seriesMonthlyPattern")} size="sm" className="[&_.zr-menu-label]:truncate" value={value.monthly} options={[
              { id: "date", label: m("seriesMonthDate") }, { id: "weekday", label: m("seriesMonthWeekday") }
            ]} onChange={(monthly) => {
              if (monthly === "date" || monthly === "weekday") update({ monthly })
            }} />
          )}
          <div className={cx("grid min-w-0 items-end gap-2", value.end === "date" && "@min-[27rem]:grid-cols-2", value.end === "count" && "@min-[27rem]:grid-cols-[minmax(0,1fr)_auto]")}>
            <SelectField label={m("seriesEnds")} size="sm" className="[&_.zr-menu-label]:truncate" value={value.end} options={[
              { id: "never", label: m("seriesNeverEnds") }, { id: "date", label: m("seriesEndOn") }, { id: "count", label: m("seriesEndAfter") }
            ]} onChange={(end) => {
              if (end === "never" || end === "date" || end === "count") update({ end })
            }} />
            {value.end === "date" && <DatePicker label={m("endDate")} size="sm" min={day} value={value.date ?? day} onChange={(date) => update({ date })} />}
            {value.end === "count" && <Field label={m("seriesCount")} className="min-w-0 @min-[27rem]:w-40" inputClassName="w-full min-w-0" placeholder={m("seriesCount")} size="sm" type="number" inputMode="numeric" value={value.count} onChange={(count) => update({ count })} />}
          </div>
        </div>
      )}
    </div>
  )
}
