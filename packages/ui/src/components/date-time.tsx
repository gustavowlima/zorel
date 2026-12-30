// A day and a time of day in the app's own look, in place of the browser's native pickers (which draw a light, foreign
// calendar). Values are plain strings: a day as "YYYY-MM-DD", a time as "HH:MM". The language follows the app's
// I18nProvider (app.tsx).
import type { ControlSize } from "./control-size"
import { parseDate, Time } from "@internationalized/date"
import { Calendar as CalendarDays, ChevronLeft, ChevronRight } from "@zorel/icons"
import { cx } from "../cx"
import { fieldLabelStyles, inputStyles, popoverStyles, visuallyHidden } from "./looks"
import { Button, Calendar, CalendarCell, CalendarGrid, DateInput, DatePicker as AriaDatePicker, DateSegment, Dialog, Group, Heading, Label, Popover, TimeField as AriaTimeField } from "react-aria-components"

const day = (value: string | undefined) => {
  try {
    return value ? parseDate(value) : null
  } catch {
    return null
  }
}

const dateSegment = "zr-date-seg rounded-tag px-0.5 outline-none [caret-color:transparent] data-[placeholder]:text-fg-dim data-[focused]:bg-accent-soft data-[focused]:text-accent-text"
const dateInputBox = (size: ControlSize) => cx(inputStyles({ size }), "zr-date-group flex items-center justify-between gap-2", size === "sm" && "min-w-37")
const navButton = "inline-flex size-(--control-h-sm) items-center justify-center rounded-full border-0 bg-transparent data-[hovered]:bg-control data-[hovered]:text-fg"

export function DatePicker({ label, value, onChange, min, max, size = "md", hideLabel }: { label: string; value: string; onChange: (day: string) => void; min?: string; max?: string; size?: ControlSize; hideLabel?: boolean }) {
  return (
    <AriaDatePicker className="zr-field zr-date group/field flex flex-col gap-1.5" value={day(value)} minValue={day(min) ?? undefined} maxValue={day(max) ?? undefined} onChange={(next) => next && onChange(next.toString())}>
      <Label className={hideLabel ? visuallyHidden : fieldLabelStyles}>{label}</Label>
      <Group className={dateInputBox(size)} data-size={size}>
        <DateInput className="zr-date-input flex items-center gap-px tabular-nums">{(segment) => <DateSegment segment={segment} className={dateSegment} />}</DateInput>
        <Button className={cx("zr-date-open", navButton, "text-fg-muted data-[pressed]:bg-control data-[pressed]:text-fg", size === "sm" && "size-(--control-h-xs)")}><CalendarDays size={16} aria-hidden /></Button>
      </Group>
      <Popover className={cx(popoverStyles, "zr-cal-pop min-w-0 p-3")} placement="bottom start">
        <Dialog className="zr-cal-dialog outline-none">
          <Calendar className="zr-cal">
            <header className="zr-cal-head mb-2 flex items-center justify-between gap-2">
              <Button slot="previous" className={cx("zr-cal-nav", navButton, "text-fg-secondary data-[disabled]:opacity-35")}><ChevronLeft size={16} aria-hidden /></Button>
              <Heading className="zr-cal-title m-0 flex-1 text-center text-body leading-body font-semibold capitalize" />
              <Button slot="next" className={cx("zr-cal-nav", navButton, "text-fg-secondary data-[disabled]:opacity-35")}><ChevronRight size={16} aria-hidden /></Button>
            </header>
            <CalendarGrid className="zr-cal-grid border-collapse [&_th]:pb-1 [&_th]:text-label [&_th]:font-medium [&_th]:text-fg-muted">{(date) => <CalendarCell date={date} className="zr-cal-cell m-px flex size-8.5 cursor-default items-center justify-center rounded-full text-small tabular-nums text-fg outline-none transition-colors duration-(--dur-fast) data-[hovered]:not-data-[selected]:bg-control data-[selected]:bg-primary data-[selected]:font-semibold data-[selected]:text-on-primary data-[outside-month]:invisible data-[unavailable]:text-fg-dim data-[unavailable]:opacity-50 data-[disabled]:text-fg-dim data-[disabled]:opacity-50 not-data-[selected]:data-[today]:text-accent-text not-data-[selected]:data-[today]:inset-ring-1 not-data-[selected]:data-[today]:inset-ring-accent-line" />}</CalendarGrid>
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
    <AriaTimeField className="zr-field zr-date group/field flex flex-col gap-1.5" value={time(value)} hourCycle={24} onChange={(next) => next && onChange(`${String(next.hour).padStart(2, "0")}:${String(next.minute).padStart(2, "0")}`)}>
      <Label className={fieldLabelStyles}>{label}</Label>
      <DateInput className={cx(dateInputBox(size), "zr-date-input gap-px tabular-nums")} data-size={size}>{(segment) => <DateSegment segment={segment} className={dateSegment} />}</DateInput>
    </AriaTimeField>
  )
}
