// Agenda (spec 031, US6): the day list's pure parts. Days are the phone's local days; the week runs Monday to Sunday.
import type { AgendaItem } from "@zorel/contracts"
import { locale } from "@zorel/i18n"

// `n` calendar days from `day`, so a daylight-saving change never moves it.
export const addDays = (day: number, n: number): number => {
  const d = new Date(day)
  d.setDate(d.getDate() + n)
  return d.getTime()
}
// The start of the phone's local day that holds `ms` (Agenda, Tarefas, the rows' times).
export const startOfDay = (ms: number = Date.now()): number => new Date(ms).setHours(0, 0, 0, 0)
export const nextDay = (day: number): number => addDays(day, 1)
export type Week = readonly [number, number, number, number, number, number, number]
// The seven days (their starts) of the week that holds `ms`, Monday first.
export function weekOf(ms: number): Week {
  const first = startOfDay(ms)
  const monday = addDays(first, -((new Date(first).getDay() + 6) % 7))
  const day = (i: number) => addDays(monday, i)
  return [day(0), day(1), day(2), day(3), day(4), day(5), day(6)]
}
const dayKey = (day: number) => {
  const date = new Date(day)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}
export const onDay = (items: ReadonlyArray<AgendaItem>, day: number) => {
  const key = dayKey(day)
  const end = nextDay(day)
  return items.filter((i) => i.dateRange ? i.dateRange.start <= key && key < i.dateRange.end : i.start >= day && i.start < end).sort((a, b) => a.start - b.start)
}

// The meetings a screen listed, by id, so a meeting's page shows the item it was opened from instead of reading the
// day again. Lost when the app restarts: the page then says it is not found.
const opened = new Map<string, AgendaItem>()
export const rememberItem = (item: AgendaItem): void => void opened.set(item.id, item)
export const openedItem = (id: string | undefined): AgendaItem | undefined => (id ? opened.get(id) : undefined)

// Today's list: the next meeting (in progress or the first still ahead), what comes after it, and what came before.
export function splitDay(items: ReadonlyArray<AgendaItem>, now: number) {
  const next = items.find((i) => i.kind === "meeting" && !i.dateRange && i.end > now)
  const rest = items.filter((i) => i !== next)
  return { next, later: rest.filter((i) => i.start > now), earlier: rest.filter((i) => i.start <= now) }
}

// A date in the interface's language, one formatter kept per language and shape ("quarta-feira, 25 de novembro").
const formats = new Map<string, Intl.DateTimeFormat>()
export function formatDay(ms: number, options: Intl.DateTimeFormatOptions): string {
  const key = `${locale()} ${JSON.stringify(options)}`
  let f = formats.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat(locale(), options)
    formats.set(key, f)
  }
  return f.format(ms)
}
