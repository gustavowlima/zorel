// A day and a time of day in the app's own look, in place of the browser's native pickers (which draw a light, foreign
// calendar). Values are plain strings: a day as "YYYY-MM-DD", a time as "HH:MM". The language follows the app's
// I18nProvider (app.tsx).
import type { ControlSize } from "./control-size.ts"
import { parseDate, Time } from "@internationalized/date"
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react"
import { Button, Calendar, CalendarCell, CalendarGrid, DateInput, DatePicker as AriaDatePicker, DateSegment, Dialog, Group, Heading, Label, Popover, TimeField as AriaTimeField } from "react-aria-components"

const day = (value: string | undefined) => {
  try {
    return value ? parseDate(value) : null
  } catch {
    return null
  }
}

export function DatePicker({ label, value, onChange, min, max, size = "md" }: { label: string; value: string; onChange: (day: string) => void; min?: string; max?: string; size?: ControlSize }) {
  return (
    <AriaDatePicker className="zr-field zr-date" value={day(value)} minValue={day(min) ?? undefined} maxValue={day(max) ?? undefined} onChange={(next) => next && onChange(next.toString())}>
      <Label className="zr-field-label">{label}</Label>
      <Group className="zr-input zr-date-group" data-size={size}>
        <DateInput className="zr-date-input">{(segment) => <DateSegment segment={segment} className="zr-date-seg" />}</DateInput>
        <Button className="zr-date-open"><CalendarDays size={16} strokeWidth={1.6} aria-hidden /></Button>
      </Group>
      <Popover className="zr-popover zr-cal-pop" placement="bottom start">
        <Dialog className="zr-cal-dialog">
          <Calendar className="zr-cal">
            <header className="zr-cal-head">
              <Button slot="previous" className="zr-cal-nav"><ChevronLeft size={16} strokeWidth={1.6} aria-hidden /></Button>
              <Heading className="zr-cal-title" />
              <Button slot="next" className="zr-cal-nav"><ChevronRight size={16} strokeWidth={1.6} aria-hidden /></Button>
            </header>
            <CalendarGrid className="zr-cal-grid">{(date) => <CalendarCell date={date} className="zr-cal-cell" />}</CalendarGrid>
          </Calendar>
        </Dialog>
      </Popover>
    </AriaDatePicker>
  )
}

const time = (value: string) => {
  const [h, m] = value.split(":").map(Number)
  return h === undefined || m === undefined || Number.isNaN(h) || Number.isNaN(m) ? null : new Time(h, m)
}

export function TimeField({ label, value, onChange, size = "md" }: { label: string; value: string; onChange: (time: string) => void; size?: ControlSize }) {
  return (
    <AriaTimeField className="zr-field zr-date" value={time(value)} hourCycle={24} onChange={(next) => next && onChange(`${String(next.hour).padStart(2, "0")}:${String(next.minute).padStart(2, "0")}`)}>
      <Label className="zr-field-label">{label}</Label>
      <DateInput className="zr-input zr-date-group zr-date-input" data-size={size}>{(segment) => <DateSegment segment={segment} className="zr-date-seg" />}</DateInput>
    </AriaTimeField>
  )
}
